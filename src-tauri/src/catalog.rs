use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use crate::config::{ChannelCatalog, ModelSettings, VENDOR_DEEPSEEK, gateway::Protocol};
use serde_json::{Value, json};

// 基于 https://cdn.deepseek.com/api-docs/codex-deepseek-setup-en.ps1 的 $ModelsJson
// （2026-09-10），移除了模板中错误的模型身份及重复规则。
const DEEPSEEK_CATALOG: &str = include_str!("../../assets/catalogs/deepseek-models.json");

const DESKTOP_INSTRUCTIONS: &str = "You are an agent working with the user in a shared desktop workspace.
Answer questions directly. For implementation tasks, inspect relevant files and follow the AGENTS.md instructions that apply to each file. Make focused changes, preserve unrelated work, and run relevant checks. Continue until the task is complete or a concrete blocker remains.
Use the tools and skills provided in this session. Respect their permission and approval requirements. Protect credentials and ask before destructive actions the user has not authorized.
Reply in the user's language. Keep progress updates brief. Distinguish verified results from assumptions and report failed checks or remaining limitations.";

// model_catalog_json replaces the whole catalog. Keep the native-only path intact.
pub fn prepare(
    home: &Path,
    executable: &Path,
    settings: &ModelSettings,
) -> Result<Option<PathBuf>, String> {
    let channels = &settings.channels;
    let deepseek = channels.iter().any(|c| c.vendor == VENDOR_DEEPSEEK);
    let gateway = channels
        .iter()
        .any(|c| matches!(c.catalog, ChannelCatalog::Gateway { .. }));
    if !gateway && !deepseek {
        return Ok(None);
    }
    let only_deepseek = channels.iter().all(|c| c.vendor == VENDOR_DEEPSEEK);
    if only_deepseek && !gateway {
        return write_catalog(home, "deepseek-models.json", DEEPSEEK_CATALOG).map(Some);
    }
    let bundled = if only_deepseek {
        Ok(br#"{"models":[]}"#.to_vec())
    } else {
        bundled_models(home, executable)
    };
    let result = bundled.and_then(|data| {
        let merged = merge(&data, settings, deepseek).ok_or("内核模型目录格式不兼容。")?;
        write_catalog(home, "combined-models.json", &merged)
    });
    match result {
        Ok(path) => Ok(Some(path)),
        Err(error) if !deepseek => {
            eprintln!("网关提示词目录不可用，保留内核默认行为：{error}");
            Ok(None)
        }
        Err(error) => Err(error),
    }
}

pub fn direct_models_changed(before: &ModelSettings, after: &ModelSettings) -> bool {
    let ([old], [new]) = (&before.channels[..], &after.channels[..]) else {
        return false;
    };
    let (ChannelCatalog::Gateway { models: a }, ChannelCatalog::Gateway { models: b }) =
        (&old.catalog, &new.catalog)
    else {
        return false;
    };
    !before.routed
        && !after.routed
        && old.id == new.id
        && old.vendor == new.vendor
        && !old.needs_translation()
        && !new.needs_translation()
        && a.iter().map(|m| &m.id).ne(b.iter().map(|m| &m.id))
}

fn bundled_models(home: &Path, executable: &Path) -> Result<Vec<u8>, String> {
    let mut command = std::process::Command::new(executable);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let result = command
        .args(["debug", "models", "--bundled"])
        .env("CODEX_HOME", home)
        .output()
        .map_err(|_| "无法读取内核自带的模型目录。")?;
    if !result.status.success() {
        return Err("当前内核不支持读取自带目录，请检查运行环境。".into());
    }
    Ok(result.stdout)
}

fn merge(data: &[u8], settings: &ModelSettings, deepseek: bool) -> Option<String> {
    let mut core: Value = serde_json::from_slice(data).ok()?;
    let native = core.get_mut("models")?.as_array_mut()?;
    // debug models emits a second copy for older consumers. Keep the authoritative field.
    for model in &mut *native {
        if model["base_instructions"].is_string()
            && model["base_instructions"] == model["model_messages"]["instructions_template"]
        {
            model.as_object_mut()?.remove("base_instructions");
        }
    }
    if deepseek {
        let catalog: Value = serde_json::from_str(DEEPSEEK_CATALOG).ok()?;
        for item in catalog["models"].as_array()? {
            if !native.iter().any(|m| m["slug"] == item["slug"]) {
                native.push(item.clone())
            }
        }
    }
    native.extend(gateway_entries(native, settings)?);
    serde_json::to_string(&core).ok()
}

fn gateway_entries(native: &[Value], settings: &ModelSettings) -> Option<Vec<Value>> {
    let mut missing = BTreeMap::new();
    let mut namespaced = BTreeMap::new();
    for channel in &settings.channels {
        let ChannelCatalog::Gateway { models } = &channel.catalog else {
            continue;
        };
        let prefix = channel.route_prefix(settings.routed);
        for route in models {
            let id = &route.id;
            let mut aliases = Vec::new();
            let multiple = route.protocols.len() > 1;
            // Direct Responses uses the upstream ID. Compatibility threads always
            // use a channel-qualified protocol, including on a single station.
            if (settings.routed || multiple)
                && (route.protocol == Protocol::Responses
                    || route.protocols.contains(&Protocol::Responses))
            {
                aliases.push(id.clone());
            }
            for protocol in route.translated_protocols() {
                let name = serde_json::to_value(protocol).ok()?;
                aliases.push(format!("xz-{}.{}/{id}", channel.id, name.as_str()?));
            }
            // Old routed threads already share the qualified compatibility names.
            if multiple {
                let namespace = prefix.strip_suffix('/').unwrap_or("xz");
                for protocol in &route.protocols {
                    if settings.routed && *protocol != Protocol::Responses {
                        continue;
                    }
                    let name = serde_json::to_value(protocol).ok()?;
                    aliases.push(format!("{namespace}.{}/{id}", name.as_str()?));
                }
            } else {
                aliases.push(format!("{prefix}{id}"));
            }
            for alias in aliases {
                if let Some(model) = native_model(native, &alias) {
                    if alias.contains('/') {
                        namespaced.insert(alias, model);
                    }
                } else {
                    missing.insert(alias, id.as_str());
                }
            }
        }
    }
    let mut entries = Vec::new();
    // Core tries full prefixes before stripping the provider. A short alias such as
    // xz-site/gpt must not steal the native metadata of xz-site/gpt-6-sol.
    for (alias, original) in namespaced {
        if alias
            .char_indices()
            .any(|(i, _)| missing.contains_key(&alias[..i]))
        {
            let mut model = original.clone();
            model["slug"] = json!(alias);
            model["visibility"] = json!("none");
            entries.push(model);
        }
    }
    for (alias, id) in missing {
        let template = native_model(native, id)
            .and_then(|m| {
                m["model_messages"]["instructions_template"]
                    .as_str()
                    .or_else(|| m["base_instructions"].as_str())
            })
            .unwrap_or(DESKTOP_INSTRUCTIONS);
        entries.push(gateway_model(&alias, template));
    }
    Some(entries)
}

// Same longest-prefix and single provider segment lookup as Core's models-manager.
fn native_model<'a>(models: &'a [Value], id: &str) -> Option<&'a Value> {
    let find = |id: &str| {
        models
            .iter()
            .filter_map(|m| Some((m["slug"].as_str()?, m)))
            .filter(|(slug, _)| id.starts_with(slug))
            .max_by_key(|(slug, _)| slug.len())
            .map(|(_, model)| model)
    };
    find(id).or_else(|| {
        let (provider, name) = id.split_once('/')?;
        if provider.is_empty()
            || name.contains('/')
            || !provider
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        {
            return None;
        }
        find(name)
    })
}

// Match Core 0.177.4 model_info_from_slug defaults. Only supply a desktop prompt,
// without advertising the native model's tools, reasoning controls or context size.
fn gateway_model(id: &str, template: &str) -> Value {
    json!({
        "slug": id, "display_name": id, "visibility": "none", "priority": 99,
        "supported_in_api": true, "supported_reasoning_levels": [], "shell_type": "unified_exec",
        "model_messages": { "instructions_template": template },
        "include_apps_usage_instructions": false,
        "default_reasoning_summary": "auto", "support_verbosity": false,
        "web_search_tool_type": "text", "supports_search_tool": false,
        "truncation_policy": { "mode": "bytes", "limit": 10000 },
        "context_window": 272000, "max_context_window": 272000,
        "effective_context_window_percent": 95, "experimental_supported_tools": [],
        "input_modalities": ["text", "image"]
    })
}

fn write_catalog(codex_home: &Path, name: &str, contents: &str) -> Result<PathBuf, String> {
    let directory = codex_home.join("codex-shell");
    fs::create_dir_all(&directory)
        .map_err(|error| format!("创建模型目录失败（{}）：{error}", directory.display()))?;
    let path = directory.join(name);
    let current = fs::read_to_string(&path).ok();
    if current.as_deref() != Some(contents) {
        let mut staged = tempfile::NamedTempFile::new_in(&directory)
            .map_err(|error| format!("创建临时模型目录失败：{error}"))?;
        staged
            .write_all(contents.as_bytes())
            .and_then(|()| staged.persist(&path).map(|_| ()).map_err(|e| e.error))
            .map_err(|error| format!("写入模型目录失败（{}）：{error}", path.display()))?;
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::{default_settings, gateway::ModelRoute};

    #[test]
    fn merge_preserves_native_metadata_and_unique_slugs() {
        let settings = default_settings();
        let source = br#"{"models":[
          {"slug":"gpt-fixture","priority":1,"model_messages":{"instructions_template":"native"},"base_instructions":"native"},
          {"slug":"deepseek-flash","priority":9,"base_instructions":"legacy"}
        ]}"#;
        let merged = merge(source, &settings, true).unwrap();
        let data: Value = serde_json::from_str(&merged).unwrap();
        let models = data["models"].as_array().unwrap();
        assert_eq!(models.len(), 3);
        assert_eq!(models[0]["slug"], "gpt-fixture");
        assert!(models[0].get("base_instructions").is_none());
        assert_eq!(
            models[0]["model_messages"]["instructions_template"],
            "native"
        );
        assert_eq!(models[1]["base_instructions"], "legacy");
        assert_eq!(models[1]["priority"], 9);
        assert_eq!(models[2]["slug"], "deepseek-v4-pro");
        assert!(merge(b"{}", &settings, true).is_none());
    }

    #[test]
    fn deepseek_templates_have_no_fixed_model_identity_or_legacy_duplicate() {
        let catalog: Value = serde_json::from_str(DEEPSEEK_CATALOG).unwrap();
        for model in catalog["models"].as_array().unwrap() {
            let template = model["model_messages"]["instructions_template"]
                .as_str()
                .unwrap();
            assert!(!template.contains("GPT-"));
            assert_eq!(template.matches("When declaring env vars").count(), 1);
            assert!(model.get("base_instructions").is_none());
        }
    }

    #[test]
    fn retains_native_templates_for_qualified_routes_and_hides_fallbacks() {
        let mut settings = default_settings();
        let channel = &mut settings.channels[0];
        channel.id = "site".into();
        let mut multi = ModelRoute::new("gpt-demo-2026".into(), Protocol::Responses);
        multi.protocols = vec![Protocol::Responses, Protocol::Chat];
        channel.catalog = ChannelCatalog::Gateway {
            models: vec![
                multi,
                ModelRoute::new("gpt-demo".into(), Protocol::Responses),
                ModelRoute::new("other/untitled".into(), Protocol::Claude),
            ],
        };
        let core = br#"{"models":[
          {"slug":"gpt","base_instructions":"general"},
          {"slug":"gpt-demo","model_messages":{"instructions_template":"specific"}}
        ]}"#;
        for routed in [false, true] {
            settings.routed = routed;
            let merged: Value =
                serde_json::from_str(&merge(core, &settings, false).unwrap()).unwrap();
            let models = merged["models"].as_array().unwrap();
            assert_eq!(models.len(), if routed { 6 } else { 7 });
            let prompt = |id: &str| {
                let model = models.iter().find(|model| model["slug"] == id).unwrap();
                assert_eq!(model["visibility"], "none");
                model["model_messages"]["instructions_template"]
                    .as_str()
                    .unwrap()
            };
            assert_eq!(prompt("xz-site.chat/gpt-demo-2026"), "specific");
            assert_eq!(
                prompt("xz-site.claude/other/untitled"),
                DESKTOP_INSTRUCTIONS
            );
            let prefix = if routed { "xz-site" } else { "xz" };
            for protocol in ["responses", "chat"] {
                assert_eq!(
                    prompt(&format!("{prefix}.{protocol}/gpt-demo-2026")),
                    "specific"
                );
            }
            assert_eq!(
                prompt(if routed {
                    "xz-site/other/untitled"
                } else {
                    "other/untitled"
                }),
                DESKTOP_INSTRUCTIONS
            );
        }
    }

    #[test]
    fn compatibility_prompts_match_the_selected_channel_and_protocol() {
        let mut settings = default_settings();
        let channel = &mut settings.channels[0];
        channel.id = "site".into();
        channel.catalog = ChannelCatalog::Gateway {
            models: vec![
                ModelRoute {
                    replacement_protocols: Some(vec![Protocol::Gemini]),
                    ..ModelRoute::new("claude-opus-5-6".into(), Protocol::Claude)
                },
                ModelRoute {
                    protocols: vec![Protocol::Responses, Protocol::Gemini],
                    ..ModelRoute::new("models/gemini-3.1-pro-preview".into(), Protocol::Responses)
                },
                ModelRoute {
                    protocols: vec![Protocol::Responses, Protocol::Chat],
                    ..ModelRoute::new("gemini-custom".into(), Protocol::Gemini)
                },
            ],
        };
        for routed in [false, true] {
            settings.routed = routed;
            let entries = gateway_entries(&[], &settings).unwrap();
            for id in [
                "xz-site.claude/claude-opus-5-6",
                "xz-site.gemini/models/gemini-3.1-pro-preview",
                "models/gemini-3.1-pro-preview",
                "xz-site.gemini/gemini-custom",
            ] {
                let mut matches = entries.iter().filter(|m| m["slug"] == id);
                let entry = matches.next().unwrap_or_else(|| panic!("missing {id}"));
                assert!(matches.next().is_none());
                assert_eq!(entry["visibility"], "none");
                assert_eq!(
                    entry["model_messages"]["instructions_template"],
                    DESKTOP_INSTRUCTIONS
                );
            }
            assert!(
                !entries
                    .iter()
                    .any(|m| m["slug"] == "xz-site.gemini/claude-opus-5-6")
            );
        }
    }

    #[test]
    fn refreshes_direct_model_edits_without_changing_the_restart_contract() {
        let mut old = default_settings();
        old.channels[0].catalog = ChannelCatalog::Gateway {
            models: vec![ModelRoute::new("model-one".into(), Protocol::Responses)],
        };
        let mut next = old.clone();
        next.channels[0].name = "Other name".into();
        assert!(!direct_models_changed(&old, &next));
        next.channels[0].catalog = ChannelCatalog::Gateway {
            models: vec![ModelRoute::new("model-two".into(), Protocol::Responses)],
        };
        assert!(direct_models_changed(&old, &next));
        next.routed = true;
        assert!(!direct_models_changed(&old, &next));
    }

    #[test]
    fn short_gateway_alias_does_not_shadow_a_native_model_on_the_same_channel() {
        let mut settings = default_settings();
        settings.routed = true;
        let channel = &mut settings.channels[0];
        channel.id = "site".into();
        channel.catalog = ChannelCatalog::Gateway {
            models: vec![
                ModelRoute::new("gpt-6-sol".into(), Protocol::Responses),
                ModelRoute::new("gpt".into(), Protocol::Responses),
            ],
        };
        let core = br#"{"models":[{"slug":"gpt-6-sol","context_window":64000}]}"#;
        let merged: Value = serde_json::from_str(&merge(core, &settings, false).unwrap()).unwrap();
        let models = merged["models"].as_array().unwrap();
        let chosen = native_model(models, "xz-site/gpt-6-sol").unwrap();
        assert_eq!(chosen["context_window"], 64000);
        assert_eq!(chosen["visibility"], "none");
    }

    #[test]
    fn optional_gateway_prompts_do_not_block_startup_without_a_catalog_reader() {
        let home = tempfile::tempdir().unwrap();
        let mut settings = default_settings();
        let missing = home.path().join("missing.exe");
        assert!(prepare(home.path(), &missing, &settings).unwrap().is_none());
        settings.channels[0].catalog = ChannelCatalog::Gateway {
            models: vec![ModelRoute::new("unknown".into(), Protocol::Chat)],
        };
        assert!(prepare(home.path(), &missing, &settings).unwrap().is_none());
    }

    #[test]
    #[ignore = "requires the staged Windows Core, bridge and Node with TypeScript support"]
    fn verify_outgoing_prompts() {
        let home = tempfile::tempdir().unwrap();
        let runtime =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("binaries/codex-x86_64-pc-windows-msvc.exe");
        let mut settings = default_settings();
        settings.routed = true;
        let channel = &mut settings.channels[0];
        channel.id = "site".into();
        let mut gpt = ModelRoute::new("gpt-6-sol".into(), Protocol::Responses);
        gpt.protocols = vec![Protocol::Responses, Protocol::Chat];
        channel.catalog = ChannelCatalog::Gateway {
            models: vec![
                gpt,
                ModelRoute::new("other/unknown".into(), Protocol::Responses),
                ModelRoute::new("demo-chat".into(), Protocol::Chat),
                ModelRoute::new("claude-opus-5-6".into(), Protocol::Claude),
                ModelRoute {
                    protocols: vec![Protocol::Responses, Protocol::Gemini],
                    ..ModelRoute::new("models/gemini-3.1-pro-preview".into(), Protocol::Responses)
                },
            ],
        };
        let mut deepseek = default_settings().channels.remove(0);
        deepseek.vendor = VENDOR_DEEPSEEK.into();
        settings.channels.push(deepseek);
        let path = prepare(home.path(), &runtime, &settings).unwrap().unwrap();
        let result = std::process::Command::new("node")
            .arg("--experimental-strip-types")
            .arg(
                Path::new(env!("CARGO_MANIFEST_DIR"))
                    .join("../tests/scripts/probe-model-prompts.mjs"),
            )
            .arg(path)
            .status()
            .unwrap();
        assert!(result.success());
    }
}
