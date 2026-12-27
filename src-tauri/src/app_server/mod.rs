use crate::codex_home::resolve_codex_home;
use crate::config::{Channel, ChannelCatalog, VENDOR_DEEPSEEK, channels_with_keys};
use crate::runtime::resolve_codex_executable;
use crate::workspace::resolve_default_project_directory;
use serde::Serialize;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Emitter, State};

pub mod thread_title;
pub mod saved_permission;
pub(crate) mod bridge;
mod diagnostics;
mod providers;
use providers::Providers;
use std::sync::Arc;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct AppServerSession {
    child: Child,
    codex_home: std::path::PathBuf,
    stdin: ChildStdin,
    providers: Option<Arc<Providers>>,
    _startup_dir: Option<tempfile::TempDir>,
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppServerProcess {
    process_id: u32,
    generation: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartedServer {
    #[serde(flatten)]
    process: AppServerProcess,
    previous_homes: Vec<String>,
    native_providers: providers::NativeProviders,
    personal_plugins: Result<Vec<crate::plugin_packages::Package>, String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct AppServerOutput {
    process_id: u32,
    generation: u64,
    line: String,
}

impl AppServerOutput {
    fn new(process: AppServerProcess, line: String) -> Self {
        Self {
            process_id: process.process_id,
            generation: process.generation,
            line,
        }
    }
}

#[derive(Default)]
pub struct AppServerState {
    session: Mutex<Option<AppServerSession>>,
    exiting: Mutex<bool>,
    next_generation: AtomicU64,
}

impl AppServerState {
    pub(crate) fn active(&self) -> Result<MutexGuard<'_, bool>, String> {
        let guard = self.exiting.try_lock().map_err(|_| {
            "正在处理数据目录、切换执行核心或退出栖舟，请稍后再试"
        })?;
        if *guard {
            return Err("栖舟正在退出".into());
        }
        Ok(guard)
    }

    pub(crate) fn shutdown(&self, finish: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
        let mut exiting = self.active()?;
        self.stop_on_exit()?;
        finish()?;
        // AppHandle::exit posts a request; prevent a restart before it runs.
        *exiting = true;
        Ok(())
    }

    pub(crate) fn stop_on_exit(&self) -> Result<(), String> {
        let mut session = self.session.try_lock().map_err(|_| "执行核心正忙，请稍后再试")?;
        stop(&mut session)
    }

    pub fn while_stopped<T>(&self, action: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
        let session = self.session.try_lock().map_err(|_| "执行核心正忙，请稍后重试")?;
        if session.is_some() {
            return Err("请先停止执行核心再切换数据目录".into());
        }
        action()
    }
}

impl Drop for AppServerState {
    fn drop(&mut self) {
        let Ok(session) = self.session.get_mut() else {
            return;
        };
        let _ = stop(session);
    }
}

#[tauri::command]
pub fn app_server_start(
    app: AppHandle,
    state: State<'_, AppServerState>,
) -> Result<StartedServer, String> {
    let _active = state.active()?;
    let mut session = state
        .session
        .try_lock()
        .map_err(|_| "执行核心正忙，请稍后重试".to_string())?;
    if let Some(current) = session.as_mut() {
        match current.child.try_wait() {
            Ok(Some(_)) => *session = None,
            Ok(None) => return Err("app-server 已经在运行".to_string()),
            Err(error) => return Err(format!("检查 app-server 状态失败：{error}")),
        }
    }

    let (settings, keys) = channels_with_keys(&app)?;
    let multi = settings.routed;
    let channel = settings.active_channel().ok_or("请在设置中新增模型渠道。")?;
    let executable = resolve_codex_executable()?;
    let codex_home = resolve_codex_home(&app)?;
    let previous_homes = crate::codex_home::previous_homes(&codex_home)?;
    crate::builtin_skills::refresh_builtins(&app, &codex_home);
    let personal_plugins = crate::plugin_packages::installed(&codex_home);
    let catalog_path = crate::catalog::prepare(&codex_home, &executable, &settings)?;
    // A disconnected workspace drive must not prevent opening other projects.
    // This empty directory is process-only: new threads require an explicit cwd.
    let (process_directory, startup_dir) = match resolve_default_project_directory(&app)?.path {
        Some(path) => (path, None),
        None => {
            let dir = tempfile::tempdir().map_err(|e| format!("无法准备内核启动目录：{e}"))?;
            (dir.path().to_owned(), Some(dir))
        }
    };
    let mut command = Command::new(&executable);
    let application =
        std::env::current_exe().map_err(|error| format!("无法解析栖舟可执行文件路径：{error}"))?;
    let tool_path =
        crate::runtime::bundled_tool_path(&application, std::env::var_os("PATH").as_deref())?;
    let mut arguments = app_server_arguments(channel, catalog_path.as_deref(), multi)?;
    let providers = Arc::new(Providers::new(settings, keys, application.with_file_name("xizhou-bridge.exe"))?);
    let native_providers = providers.configure(&mut command, &codex_home, &mut arguments)?;
    let log_providers = Arc::downgrade(&providers);
    let mcp_env = crate::mcp_credentials::read_environment(&codex_home)?;
    command
        .args(arguments)
        .current_dir(process_directory)
        .env("CODEX_HOME", &codex_home)
        .envs(&mcp_env)
        .env("PATH", tool_path)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        // xizhou ships a standalone CLI and setup helper, not a registered MSIX Core.
        // A parent desktop app's selection belongs only to its own runtime.
        if application.with_file_name("codex.exe").canonicalize().is_ok_and(|p| p == executable) {
            command.env_remove("CODEX_WINDOWS_REGISTERED_CORE");
        }
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = command
        .spawn()
        .map_err(|error| format!("启动 {} 失败：{error}", executable.display()))?;

    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| "无法连接 app-server stdin".to_string())?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "无法连接 app-server stdout".to_string())?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| "无法连接 app-server stderr".to_string())?;
    let process_id = child.id();
    let process = AppServerProcess {
        process_id,
        generation: state.next_generation.fetch_add(1, Ordering::Relaxed) + 1,
    };

    let event_app = app.clone();
    let output_process = process;
    let stopped_process = process;
    *session = Some(AppServerSession {
        child,
        codex_home,
        stdin,
        providers: Some(providers),
        _startup_dir: startup_dir,
    });
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let _ = event_app.emit(
                "app-server://message",
                AppServerOutput::new(output_process, line),
            );
        }
        {
            use tauri::Manager;
            if let Some(state) = event_app.try_state::<AppServerState>()
                && let Ok(mut session) = state.session.lock()
                && state.next_generation.load(Ordering::Relaxed) == stopped_process.generation
                && let Some(current) = session.as_mut()
            {
                current.providers.take();
            }
        }
        let _ = event_app.emit("app-server://stopped", stopped_process);
    });

    let log_process = process;
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            let Some(providers) = log_providers.upgrade() else {
                break;
            };
            let secrets = providers
                .log_secrets()
                .chain(mcp_env.values().map(String::as_str));
            let line = diagnostics::redact(&line, secrets);
            let _ = app.emit_to("main", "app-server://log", AppServerOutput::new(log_process, line));
        }
    });

    Ok(StartedServer { process, previous_homes, personal_plugins, native_providers })
}

#[tauri::command]
pub async fn prepare_model_bridge(
    state: State<'_, AppServerState>,
    generation: u64,
    legacy: bool,
) -> Result<String, String> {
    let providers = {
        let session = state.session.lock().map_err(|_| "运行环境不可用")?;
        if state.next_generation.load(Ordering::Relaxed) != generation {
            return Err("运行环境已切换".into());
        }
        session.as_ref().and_then(|s| s.providers.clone()).ok_or("执行核心已退出")?
    };
    tauri::async_runtime::spawn_blocking(move || providers.prepare(legacy)).await
        .map_err(|_| "兼容组件启动失败")?
}

fn app_server_arguments(
    channel: &Channel,
    catalog_path: Option<&Path>,
    routed: bool,
) -> Result<Vec<String>, String> {
    let mut arguments = vec![
        "app-server".to_string(),
        "--stdio".to_string(),
        "-c".to_string(),
        "features.code_mode_host=true".to_string(),
        // Native migration is required for editing pre-paginated session history.
        "-c".to_string(),
        "features.background_paginated_rollout_migration=true".to_string(),
    ];
    // Let Core choose MXC when available, including for migrated elevated homes.
    #[cfg(windows)]
    arguments.extend(["-c".to_string(), "features.prefer_mxc=true".to_string()]);
    if let Some(model) = &channel.conversation.model_id {
        arguments.extend(["-c".into(), format!("model={}", serde_json::json!(model))]);
    }
    if routed || matches!(channel.catalog, ChannelCatalog::Gateway { .. }) {
        arguments.extend(["-c".to_string(), "features.api_key_model_discovery=false".to_string()]);
    }
    if let Some(catalog_path) = catalog_path {
        let encoded = serde_json::to_string(&catalog_path.to_string_lossy())
            .map_err(|error| format!("模型目录路径编码失败：{error}"))?;
        arguments.extend(["-c".to_string(), format!("model_catalog_json={encoded}")]);
    }
    // Multi-channel defaults are set on the thread, never on another provider.
    if routed { return Ok(arguments); }
    if channel.vendor == VENDOR_DEEPSEEK {
        arguments.extend(["-c".to_string(), "web_search=\"disabled\"".to_string()]);
    }
    let conversation = &channel.conversation;
    if let Some(reasoning_effort) = &conversation.reasoning_effort {
        arguments.extend([
            "-c".to_string(),
            format!("model_reasoning_effort={reasoning_effort}"),
        ]);
    }
    if let Some(reasoning_summary) = &conversation.reasoning_summary {
        arguments.extend([
            "-c".to_string(),
            format!("model_reasoning_summary={reasoning_summary}"),
        ]);
    }
    if let Some(verbosity) = &conversation.verbosity {
        arguments.extend(["-c".to_string(), format!("model_verbosity={verbosity}")]);
    }
    if !conversation.service_tier.is_empty() {
        arguments.extend([
            "-c".to_string(),
            format!("service_tier=\"{}\"", conversation.service_tier),
        ]);
    }
    Ok(arguments)
}

#[tauri::command]
pub fn app_server_send(line: String, state: State<'_, AppServerState>) -> Result<(), String> {
    let mut session = state
        .session
        .lock()
        .map_err(|_| "app-server 状态锁已损坏".to_string())?;
    let session = session
        .as_mut()
        .ok_or_else(|| "app-server 尚未启动".to_string())?;
    writeln!(session.stdin, "{line}")
        .map_err(|error| format!("发送 app-server 消息失败：{error}"))?;
    session
        .stdin
        .flush()
        .map_err(|error| format!("刷新 app-server stdin 失败：{error}"))
}

#[tauri::command]
pub fn app_server_stop(state: State<'_, AppServerState>) -> Result<(), String> {
    let mut session = state
        .session
        .lock()
        .map_err(|_| "app-server 状态锁已损坏".to_string())?;
    stop(&mut session)
}

fn stop(session: &mut Option<AppServerSession>) -> Result<(), String> {
    if let Some(current) = session.as_mut() {
        current
            .child
            .kill()
            .map_err(|error| format!("停止 app-server 失败：{error}"))?;
        current
            .child
            .wait()
            .map_err(|error| format!("等待 app-server 退出失败：{error}"))?;
        *session = None;
    }
    Ok(())
}

#[cfg(test)]
#[path = "app_server_tests.rs"]
mod tests;
