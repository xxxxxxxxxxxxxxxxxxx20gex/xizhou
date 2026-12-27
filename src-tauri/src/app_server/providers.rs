use super::bridge::{self, Bridge};
use crate::config::{
    Channel, ChannelCatalog, ModelSettings, VENDOR_DEEPSEEK,
    gateway::{Protocol, responses_root},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
};

pub const COMPAT: &str = "xizhou_compat";
const LEGACY: &str = "codex_shell_gateway";

#[derive(Serialize)]
pub struct NativeOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    web_search: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    model_verbosity: Option<String>,
}

pub type NativeProviders = BTreeMap<String, NativeOptions>;

fn has_responses(channel: &Channel) -> bool {
    match &channel.catalog {
        ChannelCatalog::VendorDefault => true,
        ChannelCatalog::Gateway { models } => models.iter().any(|m| {
            m.protocol == Protocol::Responses || m.protocols.contains(&Protocol::Responses)
        }),
        ChannelCatalog::File { .. } => false,
    }
}

fn env_name(id: &str) -> String {
    format!(
        "XIZHOU_KEY_NATIVE_{}",
        id.to_ascii_uppercase().replace('-', "_")
    )
}

// Preserve explicit exclusions when adding our private provider variables.
fn shell_exclusions(home: &Path) -> Result<String, String> {
    #[derive(Default, Deserialize)]
    struct Policy {
        #[serde(default)]
        exclude: Vec<String>,
    }
    #[derive(Deserialize)]
    struct Config {
        #[serde(default)]
        shell_environment_policy: Policy,
    }
    let mut exclude = match std::fs::read_to_string(home.join("config.toml")) {
        Ok(raw) => {
            toml::from_str::<Config>(&raw)
                .map_err(|_| "无法解析内核命令环境配置")?
                .shell_environment_policy
                .exclude
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => vec![],
        Err(_) => return Err("无法读取内核命令环境配置".into()),
    };
    exclude.push("XIZHOU_KEY_*".into());
    Ok(format!(
        "shell_environment_policy.exclude={}",
        serde_json::json!(exclude)
    ))
}

fn register(args: &mut Vec<String>, provider: &str, url: &str, env: &str) {
    let url = serde_json::json!(url);
    let entry = format!(
        r#"model_providers.{provider}={{name="xizhou",base_url={url},wire_api="responses",env_key="{env}",requires_openai_auth=false,request_max_retries=0,stream_max_retries=0}}"#
    );
    args.extend(["-c".into(), entry]);
}

pub struct Worker {
    token: String,
    process: Mutex<Option<Bridge>>,
}

impl Worker {
    fn new() -> Result<Self, String> {
        Ok(Self {
            token: bridge::token()?,
            process: Mutex::new(None),
        })
    }

    pub fn endpoint(&self) -> Option<(String, String)> {
        self.process
            .lock()
            .ok()?
            .as_ref()
            .map(|b| (b.base_url.clone(), self.token.clone()))
    }
}

// Workers are scoped to one Core generation. Their handshake never takes the
// app-server stdin lock, so a slow or absent translator cannot stall native calls.
pub struct Providers {
    pub settings: ModelSettings,
    keys: BTreeMap<String, String>,
    bridge_path: PathBuf,
    pub compat: Worker,
    pub legacy: Worker,
}

impl Providers {
    pub fn new(
        settings: ModelSettings,
        keys: BTreeMap<String, String>,
        bridge_path: PathBuf,
    ) -> Result<Self, String> {
        Ok(Self {
            settings,
            keys,
            bridge_path,
            compat: Worker::new()?,
            legacy: Worker::new()?,
        })
    }

    pub(super) fn log_secrets(&self) -> impl Iterator<Item = &str> {
        self.keys.values().map(String::as_str)
            .chain([self.compat.token.as_str(), self.legacy.token.as_str()])
    }

    pub fn configure(
        &self,
        command: &mut Command,
        home: &Path,
        args: &mut Vec<String>,
    ) -> Result<NativeProviders, String> {
        let mut native = BTreeMap::new();
        let mut default = None;
        for channel in &self.settings.channels {
            let Some(key) = self.keys.get(&channel.id) else {
                continue;
            };
            if !has_responses(channel) {
                continue;
            }
            if !crate::config::is_allowed_base_url(&channel.base_url) {
                return Err("请检查渠道地址。".into());
            }
            let provider = format!("xz-{}", channel.id);
            let env = env_name(&channel.id);
            let base = responses_root(&channel.base_url);
            register(args, &provider, &base, &env);
            command.env(&env, key);
            // A single never-routed station has no prefixed models or scoped
            // reasoning to unwrap. Its original provider can still go direct.
            if !self.settings.routed && !channel.needs_translation() {
                register(args, LEGACY, &base, &env);
                native.insert(
                    LEGACY.into(),
                    NativeOptions {
                        web_search: None,
                        model_verbosity: None,
                    },
                );
            }
            if self.settings.active_channel_id.as_ref() == Some(&channel.id) {
                default = Some(provider.clone());
            }
            native.insert(
                provider,
                NativeOptions {
                    web_search: (channel.vendor == VENDOR_DEEPSEEK).then_some("disabled"),
                    model_verbosity: channel.conversation.verbosity.clone(),
                },
            );
        }
        // No native route: initialize Core without contacting an arbitrary channel.
        // The real loopback address is set on thread/start after the lazy handshake.
        let default = default
            .or_else(|| native.keys().next().cloned())
            .unwrap_or_else(|| {
                register(args, COMPAT, "http://127.0.0.1:0/v1", "XIZHOU_KEY_COMPAT");
                COMPAT.into()
            });
        args.extend([
            "-c".into(),
            format!(r#"model_provider="{default}""#),
            "-c".into(),
            shell_exclusions(home)?,
        ]);
        command
            .env_remove("OPENAI_API_KEY")
            .env("XIZHOU_KEY_COMPAT", &self.compat.token)
            .env("XIZHOU_KEY_LEGACY", &self.legacy.token);
        let mut bypass = std::env::var_os("NO_PROXY").unwrap_or_default();
        if !bypass.is_empty() {
            bypass.push(",");
        }
        bypass.push("127.0.0.1");
        command.env("NO_PROXY", bypass);
        Ok(native)
    }

    pub fn prepare(&self, legacy: bool) -> Result<String, String> {
        let worker = if legacy { &self.legacy } else { &self.compat };
        let mut slot = worker.process.lock().map_err(|_| "兼容组件状态不可用")?;
        if let Some(active) = slot.as_mut() {
            return active.check();
        }
        let process = Bridge::launch(
            &self.bridge_path,
            &self.settings.channels,
            self.settings.routed,
            &self.keys,
            &worker.token,
            legacy,
        )?
        .ok_or("当前没有可用的兼容渠道。")?;
        let url = process.base_url.clone();
        *slot = Some(process);
        Ok(url)
    }
}
