use super::*;
use crate::config::ModelSettings;

// Explicitly opt-in: do not load or migrate the user's settings during normal tests.
#[test]
#[ignore = "uses the explicitly named active Windows channel"]
fn probe_named_gateway() -> Result<(), String> {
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
    let key =
        crate::credentials::read_channel_secret(&channel.id)?.ok_or("No channel credential")?;
    let started = std::time::Instant::now();
    let report = tauri::async_runtime::block_on(discover(&channel.base_url, &key, |models| {
        println!(
            "primary_ms={} models={}",
            started.elapsed().as_millis(),
            models.len()
        );
    }))
    .map_err(|_| "Directory request failed")?;
    println!(
        "total_ms={} status={} models={:?}",
        started.elapsed().as_millis(),
        report.status,
        report.model_count
    );
    println!(
        "public_only={} tools={}",
        report.models.iter().filter(|m| m.public_only).count(),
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
        let mut probe = channel.clone();
        let protocol = match std::env::var("XIZHOU_PROBE_PROTOCOL").as_deref() {
            Ok("responses") => Protocol::Responses,
            Ok("chat") => Protocol::Chat,
            Ok("claude") => Protocol::Claude,
            Ok("gemini") => Protocol::Gemini,
            _ => return Err("Choose a probe protocol".into()),
        };
        if !item.protocols.is_empty() && !item.protocols.contains(&protocol) {
            return Err("Protocol not advertised".into());
        }
        let mut route = ModelRoute::new(id.clone(), protocol);
        route.google_auth = item.google_auth;
        probe.catalog = crate::config::ChannelCatalog::Gateway {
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
            &token, true,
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
