use super::*;
use crate::config::{Channel, ChannelCatalog, ModelSettings};

// Explicitly opt-in: do not load or migrate the user's settings during normal tests.
fn active_channel() -> Result<Channel, String> {
    let name = std::env::var("XIZHOU_PROBE_CHANNEL").map_err(|_| "Missing channel name")?;
    let root = std::env::var_os("APPDATA").ok_or("AppData not available")?;
    let path = std::path::PathBuf::from(root).join("com.codexshell.desktop/settings.json");
    let settings: ModelSettings =
        serde_json::from_slice(&std::fs::read(path).map_err(|_| "Cannot load settings")?)
            .map_err(|_| "Invalid settings")?;
    let channel = settings
        .active_channel()
        .filter(|c| c.name == name)
        .ok_or("Active channel mismatch")?;
    let endpoint = models_endpoint(&channel.base_url, Protocol::Responses)?;
    if !endpoint.starts_with("https://") {
        return Err("HTTPS required".into());
    }
    Ok(channel.clone())
}

#[test]
#[ignore = "uses the explicitly named active Windows channel"]
fn probe_named_gateway() -> Result<(), String> {
    let channel = active_channel()?;
    let key =
        crate::credentials::read_channel_secret(&channel.id)?.ok_or("No channel credential")?;
    let started = std::time::Instant::now();
    let report = tauri::async_runtime::block_on(discover(&channel.base_url, &key))
        .map_err(|_| "Directory request failed")?;
    println!(
        "total_ms={} status={} models={:?}",
        started.elapsed().as_millis(),
        report.status,
        report.model_count
    );
    println!(
        "tools={}",
        report.models.iter().filter(|m| m.tool_only).count()
    );
    report.model_count.ok_or("Invalid model response")?;
    if let Ok(id) = std::env::var("XIZHOU_PROBE_MODEL") {
        use crate::config::gateway::{ModelRoute, Protocol};
        let item = report
            .models
            .iter()
            .find(|m| m.id == id && !m.tool_only)
            .ok_or("Model not listed")?;
        let mut probe = channel;
        let protocol = match std::env::var("XIZHOU_PROBE_PROTOCOL").as_deref() {
            Ok("responses") => Protocol::Responses,
            Ok("chat") => Protocol::Chat,
            Ok("claude") => Protocol::Claude,
            Ok("gemini") => Protocol::Gemini,
            _ => return Err("Choose a probe protocol".into()),
        };
        let mut route = ModelRoute::new(id.clone(), protocol);
        route.google_auth = item.google_auth;
        probe.catalog = ChannelCatalog::Gateway {
            models: vec![
                route,
                ModelRoute::new("probe-unused".into(), Protocol::Chat),
            ],
        };
        let executable = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("binaries/xizhou-bridge-x86_64-pc-windows-msvc.exe");
        let token = crate::app_server::bridge::token()?;
        let local = crate::app_server::bridge::Bridge::launch(
            &executable,
            std::slice::from_ref(&probe),
            false,
            &std::collections::BTreeMap::from([(probe.id.clone(), key)]),
            &token,
            true,
        )?
        .ok_or("No bridge")?;
        tauri::async_runtime::block_on(async {
            let client = reqwest::Client::builder()
                .no_proxy()
                .timeout(Duration::from_secs(45))
                .redirect(reqwest::redirect::Policy::none())
                .retry(reqwest::retry::never())
                .build()
                .map_err(|_| "Client unavailable")?;
            let mut response = client
                .post(format!("{}/responses", local.base_url))
                .bearer_auth(&token)
                .json(&serde_json::json!({
                    "model": id,
                    "input": [{"role":"user","content":[{"type":"input_text","text":"Answer only OK."}]}],
                    "store": false, "stream": true, "max_output_tokens": 96
                }))
                .send().await.map_err(|_| "Request failed")?;
            println!("probe status={}", response.status().as_u16());
            if !response.status().is_success() {
                return Err("Upstream rejected request");
            }
            let mut data = Vec::new();
            while let Some(chunk) = response.chunk().await.map_err(|_| "Stream failed")? {
                data.extend_from_slice(&chunk);
                if data.len() > 128 * 1024 {
                    return Err("Stream too large");
                }
            }
            let text = std::str::from_utf8(&data).map_err(|_| "Not UTF-8")?;
            if !text.contains("response.completed") || !text.contains("OK") {
                return Err("No completed text response");
            }
            println!("Live stream completed with expected text");
            Ok(())
        })?;
    }
    Ok(())
}

// One paid scenario via the configured compatibility route. Only the temporary
// bridge receives the channel credential. The Node probe gets a loopback token.
#[test]
#[ignore = "opt-in paid agent scenario on the named active gateway"]
fn probe_agent_behavior() -> Result<(), String> {
    use crate::app_server::bridge;
    use std::io::Write;
    use std::process::{Command, Stdio};

    let scenario = std::env::var("XIZHOU_PROBE_SCENARIO").map_err(|_| "Missing scenario")?;
    let model = std::env::var("XIZHOU_PROBE_MODEL").map_err(|_| "Missing model")?;
    let protocol = std::env::var("XIZHOU_PROBE_PROTOCOL").map_err(|_| "Missing protocol")?;
    let mut channel = active_channel()?;
    let ChannelCatalog::Gateway { models } = &mut channel.catalog else {
        return Err("Expected a gateway model".into());
    };
    models.retain(|route| route.id == model);
    let [route] = models.as_mut_slice() else {
        return Err("Choose one configured gateway model".into());
    };
    if route.protocol == Protocol::Responses || serde_json::json!(route.protocol) != protocol {
        return Err("Choose the saved chat, claude or gemini protocol".into());
    }
    route.protocols = vec![route.protocol];
    let key =
        crate::credentials::read_channel_secret(&channel.id)?.ok_or("No channel credential")?;
    channel.id = "probe".into();
    let settings = ModelSettings {
        schema_version: 0,
        active_channel_id: Some(channel.id.clone()),
        routed: true,
        channels: vec![channel],
    };
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let home = tempfile::tempdir().map_err(|_| "Cannot create temporary home")?;
    let catalog = crate::catalog::prepare(
        home.path(),
        &root.join("binaries/codex-x86_64-pc-windows-msvc.exe"),
        &settings,
    )?
    .ok_or("Missing model catalog")?;
    let token = bridge::token()?;
    let local = bridge::Bridge::launch(
        &root.join("binaries/xizhou-bridge-x86_64-pc-windows-msvc.exe"),
        &settings.channels,
        true,
        &std::collections::BTreeMap::from([("probe".into(), key)]),
        &token,
        false,
    )?
    .ok_or("No compatibility route")?;
    let mut probe = Command::new("node")
        .arg("--experimental-strip-types")
        .arg(root.join("../tests/scripts/agent-behavior/live.mjs"))
        .arg(catalog)
        .arg(format!("xz-probe.{protocol}/{model}"))
        .arg(scenario)
        .stdin(Stdio::piped())
        .spawn()
        .map_err(|_| "Cannot start agent probe")?;
    let packet = serde_json::json!({ "endpoint": local.base_url, "token": token });
    probe
        .stdin
        .take()
        .ok_or("No probe input")?
        .write_all(packet.to_string().as_bytes())
        .map_err(|_| "Cannot pass probe endpoint")?;
    if !probe.wait().map_err(|_| "Cannot wait for probe")?.success() {
        return Err("Agent probe failed".into());
    }
    Ok(())
}
