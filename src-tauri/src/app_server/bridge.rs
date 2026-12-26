use crate::config::{
    Channel, ChannelCatalog, VENDOR_DEEPSEEK,
    gateway::{ModelRoute, Protocol},
};
use std::collections::BTreeMap;
use std::{
    io::{BufRead, BufReader, Read, Write},
    path::Path,
    process::{Child, Command, Stdio},
    sync::mpsc,
    time::Duration,
};

pub(crate) struct Bridge {
    child: Child,
    pub base_url: String,
}

impl Drop for Bridge {
    fn drop(&mut self) {
        // Dropping the pipe also handles unexpected termination of the desktop app.
        self.child.stdin.take();
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[derive(serde::Deserialize)]
struct Ready {
    port: u16,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Destination<'a> {
    prefix: String,
    base_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    protocol_paths: Option<&'static BTreeMap<String, String>>,
    key: &'a str,
    models: std::borrow::Cow<'a, [ModelRoute]>,
    verbosity: Option<&'a str>,
    disable_search: bool,
}

#[derive(serde::Serialize)]
struct Start<'a> {
    token: &'a str,
    channels: Vec<Destination<'a>>,
}

// A single slash also lets Core resolve provider/model against its native metadata.
pub fn prefix(channel: &Channel, multi: bool) -> String {
    if multi {
        format!("xz-{}/", channel.id)
    } else {
        String::new()
    }
}

fn configuration<'a>(
    channels: &'a [Channel],
    multi: bool,
    keys: &'a BTreeMap<String, String>,
    token: &'a str,
    legacy: bool,
) -> Result<Option<Start<'a>>, String> {
    use std::borrow::Cow;
    let mut destinations = Vec::new();
    for channel in channels {
        let Some(key) = keys.get(&channel.id) else {
            continue;
        };
        if !crate::config::is_allowed_base_url(&channel.base_url) || key.is_empty() {
            return Err("请检查渠道地址和密钥。".into());
        }
        let models = match &channel.catalog {
            ChannelCatalog::Gateway { models } if !legacy => {
                let translated: Vec<_> = models.iter().filter_map(translated_route).collect();
                if translated.is_empty() {
                    continue;
                }
                Cow::Owned(translated)
            }
            ChannelCatalog::VendorDefault if !legacy => continue,
            ChannelCatalog::Gateway { models } => Cow::Borrowed(models.as_slice()),
            ChannelCatalog::VendorDefault => {
                let Some(id) = &channel.conversation.model_id else {
                    continue;
                };
                Cow::Owned(vec![ModelRoute::new(id.clone(), Protocol::Responses)])
            }
            ChannelCatalog::File { .. } => return Err("不支持文件模型目录。".into()),
        };
        crate::config::gateway::validate(&models)?;
        destinations.push(Destination {
            prefix: prefix(channel, multi || !legacy),
            base_url: crate::config::gateway::responses_root(&channel.base_url),
            protocol_paths: crate::config::gateway::compatible_service(&channel.base_url)
                .map(|(service, _)| &service.paths),
            key,
            models,
            verbosity: channel.conversation.verbosity.as_deref(),
            disable_search: channel.vendor == VENDOR_DEEPSEEK,
        });
    }
    if destinations.is_empty() {
        return Ok(None);
    }
    Ok(Some(Start {
        token,
        channels: destinations,
    }))
}

// Compatibility workers never need direct-only keys or Responses routes.
// Keep qualified names for multi-protocol entries even after filtering.
fn translated_route(route: &ModelRoute) -> Option<ModelRoute> {
    let mut target = route.clone();
    target.protocols.retain(|p| *p != Protocol::Responses);
    if target.protocol != Protocol::Responses && !target.protocols.contains(&target.protocol) {
        target.protocols.push(target.protocol);
    }
    if target.protocol == Protocol::Responses {
        target.protocol = *target.protocols.first()?;
        target.effort = None;
    }
    Some(target)
}

pub(crate) fn token() -> Result<String, String> {
    let mut bytes = [0; 32];
    rustls::crypto::ring::default_provider()
        .secure_random
        .fill(&mut bytes)
        .map_err(|_| "无法创建兼容组件会话")?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

impl Bridge {
    pub fn check(&mut self) -> Result<String, String> {
        match self.child.try_wait() {
            Ok(None) => Ok(self.base_url.clone()),
            _ => Err("模型兼容组件已退出，请重启执行核心后重试。".into()),
        }
    }

    pub(crate) fn launch(
        executable: &Path,
        channels: &[Channel],
        multi: bool,
        keys: &BTreeMap<String, String>,
        token: &str,
        legacy: bool,
    ) -> Result<Option<Self>, String> {
        let Some(start) = configuration(channels, multi, keys, token, legacy)? else {
            return Ok(None);
        };
        let packet = serde_json::to_vec(&start).map_err(|_| "无法编码兼容通道配置")?;
        if packet.len() >= 8 * 1024 * 1024 {
            return Err("兼容通道配置过长".into());
        }
        let mut cmd = Command::new(executable);
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .env_clear();
        for name in ["SystemRoot", "WINDIR", "TEMP", "TMP"] {
            if let Some(value) = std::env::var_os(name) {
                cmd.env(name, value);
            }
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(super::CREATE_NO_WINDOW);
        }
        let mut process = Self {
            child: cmd
                .spawn()
                .map_err(|_| "无法启动模型兼容组件，请检查安装文件。")?,
            base_url: String::new(),
        };
        let mut stdin = process.child.stdin.take().ok_or("无法连接兼容组件")?;
        let stdout = process.child.stdout.take().ok_or("无法连接兼容组件")?;
        let (send, receive) = mpsc::sync_channel(1);
        std::thread::spawn(move || {
            let mut line = String::new();
            if stdin
                .write_all(&packet)
                .and_then(|_| stdin.write_all(b"\n"))
                .is_ok()
                && BufReader::new(stdout.take(1024))
                    .read_line(&mut line)
                    .is_ok()
                && let Ok(ready) = serde_json::from_str::<Ready>(&line)
                && ready.port != 0
            {
                let _ = send.send((ready, stdin));
            }
        });
        let (ready, pipe) = receive
            .recv_timeout(Duration::from_secs(5))
            .map_err(|_| "模型兼容组件启动失败，请检查配置或切回原生渠道。")?;
        process.child.stdin = Some(pipe);
        process.base_url = format!("http://127.0.0.1:{}/v1", ready.port);
        Ok(Some(process))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn binds_matching_keys_and_exact_ids_without_implicit_fallback() {
        let mut channels = crate::config::default_settings().channels;
        let first = &mut channels[0];
        first.id = "first".into();
        first.conversation.model_id = Some("a/B".into());
        let mut second = first.clone();
        second.id = "second".into();
        second.base_url = "https://other.example/v1".into();
        second.catalog = ChannelCatalog::Gateway {
            models: vec![ModelRoute {
                effort: Some("high".into()),
                protocols: vec![Protocol::Claude, Protocol::Chat],
                ..ModelRoute::new("a/B".into(), Protocol::Claude)
            }],
        };
        let keys = BTreeMap::from([("first".into(), "one".into())]);
        assert!(
            configuration(&channels, false, &keys, "mock", false)
                .unwrap()
                .is_none()
        );
        assert_eq!(
            configuration(&channels, true, &keys, "mock", true)
                .unwrap()
                .unwrap()
                .channels[0]
                .prefix,
            "xz-first/"
        );
        channels.push(second);
        let mut keys = BTreeMap::from([
            ("first".into(), "one".into()),
            ("stale".into(), "orphan".into()),
        ]);
        {
            let packet = configuration(&channels, true, &keys, "mock", true)
                .unwrap()
                .unwrap();
            assert_eq!(packet.channels.len(), 1);
            assert_eq!(packet.channels[0].prefix, "xz-first/");
        }
        keys.insert("second".into(), "two".into());
        let packet = serde_json::to_value(
            configuration(&channels, true, &keys, "mock", true)
                .unwrap()
                .unwrap(),
        )
        .unwrap();
        assert_eq!(packet["channels"][0]["models"][0]["id"], "a/B");
        assert_eq!(packet["channels"][1]["prefix"], "xz-second/");
        assert_eq!(packet["channels"][1]["key"], "two");
        assert_eq!(packet["channels"][1]["models"][0]["protocol"], "claude");
        assert_eq!(packet["channels"][1]["models"][0]["effort"], "high");
        assert_eq!(
            packet["channels"][1]["models"][0]["protocols"],
            serde_json::json!(["claude", "chat"])
        );
        assert!(packet["channels"][0]["models"][0].get("effort").is_none());
        assert_eq!(packet["channels"][1]["baseUrl"], "https://other.example/v1");
        assert!(!packet.to_string().contains("orphan"));
        let packet = configuration(&channels, true, &keys, "mock", false)
            .unwrap()
            .unwrap();
        assert_eq!(packet.channels.len(), 1);
        assert_eq!(packet.channels[0].prefix, "xz-second/");
        let mixed = ModelRoute {
            protocols: vec![Protocol::Responses, Protocol::Chat],
            ..ModelRoute::new("both".into(), Protocol::Responses)
        };
        let translated = translated_route(&mixed).unwrap();
        assert_eq!(translated.protocol, Protocol::Chat);
        assert_eq!(translated.protocols, vec![Protocol::Chat]);
    }

    #[test]
    fn official_service_routes_share_one_host_and_never_rewrite_relay_paths() {
        use crate::config::gateway::{compatible_service, responses_root};
        for (base, expected) in [
            (
                "https://open.bigmodel.cn/api/anthropic",
                "https://open.bigmodel.cn/api/v1",
            ),
            (
                "https://dashscope.aliyuncs.com/apps/anthropic/v1/",
                "https://dashscope.aliyuncs.com/compatible-mode/v1",
            ),
            (
                "https://ws-test.cn-beijing.maas.aliyuncs.com/api/v1",
                "https://ws-test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
            ),
        ] {
            assert_eq!(responses_root(base), expected);
            let mut channels = crate::config::default_settings().channels;
            let channel = &mut channels[0];
            channel.base_url = base.into();
            channel.conversation.model_id = Some("glm-5.3".into());
            let keys = BTreeMap::from([(channel.id.clone(), "test".into())]);
            let packet = serde_json::to_value(
                configuration(&channels, true, &keys, "mock", true)
                    .unwrap()
                    .unwrap(),
            )
            .unwrap();
            assert_eq!(packet["channels"][0]["baseUrl"], expected);
            let paths = &packet["channels"][0]["protocolPaths"];
            assert!(paths["claude"].as_str().unwrap().ends_with("/anthropic/v1"));
            assert!(paths["chat"].as_str().unwrap().starts_with('/'));
        }
        for base in [
            "https://relay.example/api/anthropic",
            "https://open.bigmodel.cn/api/coding/paas/v4",
            "https://open.bigmodel.cn.example/api/v1",
            "https://coder.dashscope.aliyuncs.com/v1",
            "https://relay.ws-test.cn-beijing.maas.aliyuncs.com/api/v1",
        ] {
            assert!(compatible_service(base).is_none());
            assert_eq!(responses_root(base), base);
        }
    }
}
