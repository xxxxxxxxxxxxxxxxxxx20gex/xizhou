use super::app_server_arguments;
use crate::config::{
    Channel, ChannelCatalog, ChannelConversationSettings, VENDOR_DEEPSEEK, VENDOR_OPENAI,
};
use std::path::Path;

#[test]
fn shutdown_never_waits_for_storage_or_core_and_can_retry() {
    let state = super::AppServerState::default();
    let storage = state.active().unwrap();
    assert!(state.shutdown(|| panic!("busy storage")).is_err());
    drop(storage);
    state
        .while_stopped(|| {
            assert!(state.shutdown(|| panic!("busy session")).is_err());
            Ok(())
        })
        .unwrap();
    assert!(state.shutdown(|| Err("installer failed".into())).is_err());
    state
        .shutdown(|| {
            assert!(state.active().is_err());
            Ok(())
        })
        .unwrap();
    assert!(state.active().is_err());
    assert!(state.shutdown(|| panic!("second shutdown")).is_err());
}

#[cfg(windows)]
#[test]
fn installer_runs_only_after_child_exit() {
    use std::os::windows::io::{AsHandle, AsRawHandle};
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    use windows::Win32::{
        Foundation::{HANDLE, WAIT_OBJECT_0},
        System::Threading::WaitForSingleObject,
    };

    let state = super::AppServerState::default();
    let mut child = Command::new("cmd.exe")
        .args(["/D", "/Q", "/K"])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .creation_flags(super::CREATE_NO_WINDOW)
        .spawn()
        .unwrap();
    let handle = child.as_handle().try_clone_to_owned().unwrap();
    *state.session.lock().unwrap() = Some(super::AppServerSession {
        stdin: child.stdin.take().unwrap(),
        codex_home: Default::default(),
        child,
        providers: None,
        _startup_dir: None,
    });
    state
        .shutdown(|| {
            assert_eq!(
                unsafe { WaitForSingleObject(HANDLE(handle.as_raw_handle()), 0) },
                WAIT_OBJECT_0
            );
            Ok(())
        })
        .unwrap();
}

fn channel(vendor: &str, base_url: &str, conversation: ChannelConversationSettings) -> Channel {
    Channel {
        id: format!("{vendor}-00000001"),
        vendor: vendor.to_string(),
        name: "渠道".to_string(),
        base_url: base_url.to_string(),
        catalog: ChannelCatalog::VendorDefault,
        conversation,
    }
}

#[test]
fn registers_only_native_destinations_without_starting_the_optional_worker() {
    use crate::config::{
        ModelSettings,
        gateway::{ModelRoute, Protocol},
    };
    let mut site = channel(
        VENDOR_DEEPSEEK,
        "https://api.deepseek.com/anthropic/",
        Default::default(),
    );
    let mut both = ModelRoute::new("shared".into(), Protocol::Chat);
    both.protocols = vec![Protocol::Chat, Protocol::Responses];
    site.catalog = ChannelCatalog::Gateway { models: vec![both] };
    let mut other = channel("gateway", "https://relay.example/v1", Default::default());
    other.catalog = ChannelCatalog::Gateway {
        models: vec![ModelRoute::new("other".into(), Protocol::Gemini)],
    };
    let keys = std::collections::BTreeMap::from([
        (site.id.clone(), "test-direct".into()),
        (other.id.clone(), "test-converted".into()),
    ]);
    let settings = ModelSettings {
        schema_version: 2,
        routed: true,
        active_channel_id: Some(site.id.clone()),
        channels: vec![site.clone(), other],
    };
    let providers = super::Providers::new(settings, keys, "missing-bridge.invalid".into()).unwrap();
    let mut args = app_server_arguments(&site, None, true).unwrap();
    let mut cmd = std::process::Command::new("unused");
    let temp = tempfile::tempdir().unwrap();
    std::fs::write(
        temp.path().join("config.toml"),
        r#"[shell_environment_policy]
exclude = ["LOCAL_PRIVATE"]"#,
    )
    .unwrap();
    let native = providers
        .configure(&mut cmd, temp.path(), &mut args)
        .unwrap();
    assert_eq!(native.len(), 1);
    assert_eq!(
        serde_json::json!(native)["xz-deepseek-00000001"]["web_search"],
        "disabled"
    );
    let args = args.join(" ");
    assert!(args.contains(r#"base_url="https://api.deepseek.com""#));
    assert!(args.contains("LOCAL_PRIVATE") && args.contains("XIZHOU_KEY_*"));
    assert!(args.contains("request_max_retries=0") && args.contains("stream_max_retries=0"));
    assert!(!args.contains("test-direct") && !args.contains("test-converted"));
    assert!(
        cmd.get_envs()
            .any(|(_, v)| v == Some(std::ffi::OsStr::new("test-direct")))
    );
    assert!(
        !cmd.get_envs()
            .any(|(_, v)| v == Some(std::ffi::OsStr::new("test-converted")))
    );
    assert!(providers.prepare(false).is_err());
    assert!(providers.compat.endpoint().is_none());
}

#[test]
fn single_native_station_preserves_unqualified_legacy_threads_without_a_worker() {
    let mut settings = crate::config::default_settings();
    let direct = channel(
        VENDOR_OPENAI,
        "https://service.example/v1",
        Default::default(),
    );
    settings.active_channel_id = Some(direct.id.clone());
    let keys = std::collections::BTreeMap::from([(direct.id.clone(), "fixture".into())]);
    settings.channels = vec![direct];
    let providers = super::Providers::new(settings, keys, "missing-bridge.invalid".into()).unwrap();
    let mut args = Vec::new();
    let mut cmd = std::process::Command::new("unused");
    let home = tempfile::tempdir().unwrap();
    let registered = providers
        .configure(&mut cmd, home.path(), &mut args)
        .unwrap();
    assert!(registered.contains_key("codex_shell_gateway"));
    assert!(registered.contains_key("xz-openai-00000001"));
    assert!(args.contains(&r#"model_provider="xz-openai-00000001""#.to_owned()));
    assert!(providers.legacy.endpoint().is_none());
}

#[test]
fn selected_gateway_models_skip_remote_discovery_on_resume() {
    use crate::config::gateway::{ModelRoute, Protocol};

    let mut channel = channel(
        "yunyi",
        "https://gateway.example/v1",
        ChannelConversationSettings::default(),
    );
    channel.catalog = ChannelCatalog::Gateway {
        models: vec![ModelRoute::new("gpt-test".into(), Protocol::Responses)],
    };
    let args = app_server_arguments(&channel, None, false).unwrap();
    assert!(
        args.windows(2)
            .any(|pair| pair == ["-c", "features.api_key_model_discovery=false"])
    );
    assert!(
        !args
            .iter()
            .any(|arg| arg.starts_with("model_catalog_json="))
    );

    channel.catalog = ChannelCatalog::VendorDefault;
    let args = app_server_arguments(&channel, None, false).unwrap();
    assert!(
        !args
            .iter()
            .any(|arg| arg.contains("api_key_model_discovery"))
    );
}

#[test]
fn builds_environment_authenticated_gateway_provider() {
    let channel = channel(
        VENDOR_OPENAI,
        "https://gateway.example/v1",
        ChannelConversationSettings {
            model_id: Some("model-id".to_string()),
            ..ChannelConversationSettings::default()
        },
    );

    let arguments =
        app_server_arguments(&channel, None, false).expect("gateway arguments should be encoded");

    assert_eq!(
        arguments,
        vec![
            "app-server",
            "--stdio",
            "-c",
            "features.code_mode_host=true",
            "-c",
            "features.background_paginated_rollout_migration=true",
            #[cfg(windows)]
            "-c",
            #[cfg(windows)]
            "features.prefer_mxc=true",
            "-c",
            "model=\"model-id\"",
            "-c",
            "service_tier=\"default\"",
        ]
    );
}

#[test]
fn omits_the_model_override_when_the_channel_has_no_default_model() {
    let channel = channel(
        VENDOR_OPENAI,
        "https://gateway.example/v1",
        ChannelConversationSettings::default(),
    );

    let arguments =
        app_server_arguments(&channel, None, false).expect("arguments should be encoded");

    assert!(
        !arguments
            .iter()
            .any(|argument| argument.starts_with("model="))
    );
    assert_eq!(
        arguments[0..4],
        [
            "app-server".to_string(),
            "--stdio".to_string(),
            "-c".to_string(),
            "features.code_mode_host=true".to_string(),
        ]
    );
}

#[test]
fn injects_the_deepseek_catalog_and_disables_web_search() {
    let channel = channel(
        VENDOR_DEEPSEEK,
        "https://api.deepseek.com",
        ChannelConversationSettings {
            model_id: Some("deepseek-flash".to_string()),
            ..ChannelConversationSettings::default()
        },
    );

    let arguments = app_server_arguments(
        &channel,
        Some(Path::new("C:/data/deepseek-models.json")),
        false,
    )
    .expect("deepseek arguments should be encoded");

    #[cfg(windows)]
    assert!(
        arguments
            .windows(2)
            .any(|pair| pair == ["-c", "features.prefer_mxc=true"])
    );
    assert!(
        !arguments
            .iter()
            .any(|arg| arg.starts_with("windows.sandbox="))
    );

    assert!(
        arguments.contains(&"model_catalog_json=\"C:/data/deepseek-models.json\"".to_string()),
        "catalog path must be injected: {arguments:?}"
    );
    assert!(
        arguments.contains(&"web_search=\"disabled\"".to_string()),
        "deepseek must disable the built-in web search: {arguments:?}"
    );
}

#[test]
fn keeps_single_site_deepseek_search_policy_when_translating_protocols() {
    let channel = channel(
        VENDOR_DEEPSEEK,
        "https://api.deepseek.com",
        ChannelConversationSettings::default(),
    );
    let args = app_server_arguments(&channel, None, false).unwrap();
    assert!(args.iter().any(|arg| arg == "web_search=\"disabled\""));
    let routed = app_server_arguments(&channel, None, true).unwrap();
    assert!(!routed.iter().any(|arg| arg.starts_with("web_search=")));
}

#[test]
fn keeps_openai_on_the_core_catalog_and_web_search() {
    let channel = channel(
        VENDOR_OPENAI,
        "https://api.openai.com/v1",
        ChannelConversationSettings::default(),
    );

    let arguments =
        app_server_arguments(&channel, None, false).expect("arguments should be encoded");

    assert!(
        !arguments
            .iter()
            .any(|argument| argument.starts_with("web_search="))
    );
    assert!(
        !arguments
            .iter()
            .any(|argument| argument.starts_with("model_catalog_json="))
    );
}

#[test]
fn includes_explicit_model_parameters() {
    let channel = channel(
        VENDOR_OPENAI,
        "https://gateway.example/v1",
        ChannelConversationSettings {
            model_id: Some("model-id".to_string()),
            reasoning_effort: Some("high".to_string()),
            reasoning_summary: Some("detailed".to_string()),
            verbosity: Some("medium".to_string()),
            service_tier: "priority".to_string(),
        },
    );

    let arguments =
        app_server_arguments(&channel, None, false).expect("model arguments should be encoded");

    assert!(arguments.ends_with(&[
        "-c".to_string(),
        "model_reasoning_effort=high".to_string(),
        "-c".to_string(),
        "model_reasoning_summary=detailed".to_string(),
        "-c".to_string(),
        "model_verbosity=medium".to_string(),
        "-c".to_string(),
        "service_tier=\"priority\"".to_string(),
    ]));
}
