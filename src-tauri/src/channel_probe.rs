use serde::Serialize;
use std::time::Duration;

use crate::config::{
    gateway::{self, Protocol},
    key_for_destination,
};
pub use cancellation::ProbeState;
use directory::{Directory, DiscoveredModel};
pub(crate) mod cancellation;
mod category;
mod directory;
#[cfg(test)]
mod discovery_tests;
#[cfg(all(test, windows))]
mod live;

/// 只读取模型目录，不发起推理；公开目录可读不代表密钥有调用权限。
const PROBE_TIMEOUT: Duration = Duration::from_secs(20);
const USER_AGENT: &str = concat!(env!("CARGO_PKG_NAME"), "/", env!("CARGO_PKG_VERSION"));

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChannelProbeReport {
    pub endpoint: String,
    pub status: u16,
    pub model_count: Option<usize>,
    pub models: Vec<DiscoveredModel>,
    pub message: String,
}

fn models_endpoint(base_url: &str, protocol: Protocol) -> Result<String, String> {
    let trimmed = base_url.trim().trim_end_matches('/');
    if !crate::config::is_allowed_base_url(trimmed) {
        return Err("Base URL 必须使用 HTTPS；本机调试地址可使用 HTTP".to_string());
    }
    if trimmed.contains(['?', '#']) {
        return Err("网关地址不能包含查询参数或片段。".to_string());
    }
    let base = match protocol {
        Protocol::Claude if reqwest::Url::parse(trimmed).is_ok_and(|url| url.path() == "/") => {
            format!("{trimmed}/v1")
        }
        Protocol::Gemini => {
            let prefix = trimmed.strip_suffix("/v1").unwrap_or(trimmed);
            if prefix.ends_with("/v1beta") {
                prefix.into()
            } else {
                format!("{prefix}/v1beta")
            }
        }
        _ => trimmed.to_string(),
    };
    Ok(format!("{base}/models"))
}

/// 优先使用界面上刚输入的密钥；没有时才回读该渠道已经保存的密钥。
fn resolve_secret(
    secret: Option<String>,
    stored: impl FnOnce() -> Result<String, String>,
) -> Result<String, String> {
    if let Some(secret) = secret
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
    {
        return Ok(secret);
    }
    stored()
}

#[cfg(test)]
fn count_models(body: &str) -> Option<usize> {
    let mut directory = Directory::default();
    directory.append(body.as_bytes())?;
    Some(directory.models.len())
}

fn describe_probe(status: u16, model_count: Option<usize>) -> String {
    match status {
        200..=299 => match model_count {
            Some(count) => format!("连接正常，模型目录返回 {count} 个模型。"),
            None => "未收到有效的模型列表，请检查服务地址和 API Key。".to_string(),
        },
        401 | 403 => "路由可达，但 API Key 被拒绝。".to_string(),
        404 => {
            "路由可达，但没有 /models 接口；请检查 Base URL 是否包含正确的版本路径。".to_string()
        }
        429 => "请求被限流，请稍后重试。".to_string(),
        other => format!("路由返回 HTTP {other}。"),
    }
}

/// rustls 需要进程级加密后端；Updater 使用 ring，这里保持同一后端。
pub(crate) fn install_crypto_provider() {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
}

/// 仅返回目录展示与选路所需字段，不回传密钥或响应正文。
#[tauri::command]
pub async fn test_channel_connection(
    app: tauri::AppHandle,
    webview: tauri::Webview,
    state: tauri::State<'_, ProbeState>,
    base_url: String,
    channel_id: Option<String>,
    secret: Option<String>,
    on_primary: tauri::ipc::Channel<Vec<DiscoveredModel>>,
) -> Result<ChannelProbeReport, String> {
    if webview.label() != "main" {
        return Err("只能从主窗口获取模型".into());
    }
    state
        .run(on_primary.id(), async {
            let api_key = resolve_secret(secret, || {
                let id = channel_id.as_deref().ok_or("请先填写 API Key")?;
                key_for_destination(&app, id, &base_url)
            })?;
            discover(&base_url, &api_key, |models| {
                // The final report also carries these models if the preview cannot be delivered.
                let _ = on_primary.send(models.to_vec());
            })
            .await
        })
        .await
}

// The catalog endpoint and the inference protocol are separate contracts.
fn directory_target(base: &str) -> (String, Protocol) {
    if let Some((service, origin)) = gateway::compatible_service(base) {
        return (format!("{origin}{}", service.catalog), Protocol::Chat);
    }
    match base {
        "https://generativelanguage.googleapis.com/v1beta/openai" => (base.into(), Protocol::Chat),
        _ if base.ends_with("/v1beta")
            || base.starts_with("https://generativelanguage.googleapis.com/")
            || base == "https://generativelanguage.googleapis.com" =>
        {
            (base.into(), Protocol::Gemini)
        }
        _ if base.starts_with("https://api.anthropic.com/")
            || base == "https://api.anthropic.com" =>
        {
            (base.into(), Protocol::Claude)
        }
        _ => (gateway::responses_root(base), Protocol::Responses),
    }
}

async fn discover(
    base: &str,
    key: &str,
    on_primary: impl Fn(&[DiscoveredModel]) + Sync,
) -> Result<ChannelProbeReport, String> {
    let base = base.trim().trim_end_matches('/');
    let started = std::time::Instant::now();
    let (catalog, native) = directory_target(base);
    // 密钥仅随每次目录请求传入。复用连接池，匿名补充请求不继承认证头。
    static CLIENT: std::sync::LazyLock<Result<reqwest::Client, String>> =
        std::sync::LazyLock::new(client);
    let client = CLIENT.clone()?;
    let first = fetch_directory(
        &client,
        models_endpoint(&catalog, native)?,
        key,
        native,
        started,
        &on_primary,
    )
    .await?;
    if native == Protocol::Responses
        && catalog == base
        && first.model_count.is_none()
        && matches!(first.status, 200 | 400 | 401 | 403 | 404 | 405)
    {
        for protocol in [Protocol::Claude, Protocol::Gemini] {
            let endpoint = models_endpoint(base, protocol)?;
            let report =
                fetch_directory(&client, endpoint, key, protocol, started, &on_primary).await?;
            if report.model_count.is_some()
                || !matches!(report.status, 200 | 400 | 401 | 403 | 404 | 405)
            {
                return Ok(report);
            }
        }
    }
    Ok(first)
}

fn client() -> Result<reqwest::Client, String> {
    install_crypto_provider();
    reqwest::Client::builder()
        .timeout(PROBE_TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .user_agent(USER_AGENT)
        .build()
        .map_err(|error| format!("无法初始化网络客户端：{error}"))
}

async fn read_body(mut response: reqwest::Response, total: &mut usize) -> Result<Vec<u8>, String> {
    let mut body = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "读取模型列表失败，请重试")?
    {
        *total += chunk.len();
        if *total > 4 * 1024 * 1024 {
            return Err("模型目录超过 4 MiB，请手动输入模型 ID。".into());
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

// Same installation prefix, fixed path, no credentials or gateway-provided URLs.
async fn public_catalog(
    client: &reqwest::Client,
    endpoint: &str,
    remaining: Duration,
    total: &mut usize,
) -> Option<Vec<u8>> {
    let base = endpoint.strip_suffix("/models")?;
    let root = base
        .strip_suffix("/v1")
        .or_else(|| base.strip_suffix("/v1beta"))
        .unwrap_or(base);
    let response = client
        .get(format!("{root}/api/pricing"))
        .timeout(remaining.min(Duration::from_secs(4)))
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    read_body(response, total).await.ok()
}

async fn fetch_directory(
    client: &reqwest::Client,
    endpoint: String,
    api_key: &str,
    protocol: Protocol,
    started: std::time::Instant,
    on_primary: &(impl Fn(&[DiscoveredModel]) + Sync),
) -> Result<ChannelProbeReport, String> {
    let paged = endpoint
        .strip_suffix("/models")
        .and_then(gateway::compatible_service)
        .is_some_and(|(service, _)| service.paged_catalog);
    let mut directory = Directory::default();
    let mut total = 0;
    let mut cursor: Option<String> = None;
    let mut pages = 0;
    loop {
        let remaining = PROBE_TIMEOUT
            .checked_sub(started.elapsed())
            .ok_or("获取模型超时，请稍后重试。")?;
        let mut url = reqwest::Url::parse(&endpoint).map_err(|_| "模型目录地址无效。")?;
        if paged {
            url.query_pairs_mut()
                .append_pair("page_size", "100")
                .append_pair("page_no", cursor.as_deref().unwrap_or("1"));
        } else if let Some(value) = cursor.as_deref() {
            let parameter = match protocol {
                Protocol::Gemini => "pageToken",
                Protocol::Claude => "after_id",
                _ => "after",
            };
            url.query_pairs_mut().append_pair(parameter, value);
        }
        let request = client.get(url).timeout(remaining);
        let request = match protocol {
            Protocol::Claude => request
                .header("x-api-key", api_key)
                .header("anthropic-version", "2023-06-01"),
            Protocol::Gemini => request.header("x-goog-api-key", api_key),
            Protocol::Chat | Protocol::Responses => request.bearer_auth(api_key),
        };
        let response = request
            .send()
            .await
            .map_err(|err| format!("无法连接 {endpoint}：{}", err.without_url()))?;
        let status = response.status().as_u16();
        let mut next = None;
        let valid = if response.status().is_success() {
            let body = read_body(response, &mut total).await?;
            if let Some(token) = directory.append(&body) {
                next = token;
                true
            } else {
                false
            }
        } else {
            false
        };
        pages += 1;
        if next.is_some() {
            if cursor == next || pages >= 10 {
                return Err("目录分页异常或超过 10 页，请手动输入模型 ID。".into());
            }
            cursor = next;
            continue;
        }
        if !valid || directory.contains_secret(api_key) {
            return Ok(ChannelProbeReport {
                endpoint,
                status,
                model_count: None,
                models: vec![],
                message: describe_probe(status, None),
            });
        }
        let mut partial = false;
        if protocol != Protocol::Responses {
            for item in &mut directory.models {
                item.catalog_protocol.get_or_insert(protocol);
                if protocol == Protocol::Gemini {
                    item.google_auth = true;
                }
            }
        }
        if directory.has_endpoint_hints {
            on_primary(&directory.models);
            let remaining = PROBE_TIMEOUT.saturating_sub(started.elapsed());
            partial = remaining.is_zero()
                || public_catalog(client, &endpoint, remaining, &mut total)
                    .await
                    .and_then(|body| directory.supplement(&body, api_key))
                    .is_none();
        }
        let model_count = Some(directory.models.len());
        return Ok(ChannelProbeReport {
            endpoint,
            status,
            models: directory.models,
            model_count,
            message: if partial {
                "已获取密钥目录，未能完整补充公开目录。".into()
            } else {
                describe_probe(status, model_count)
            },
        });
    }
}

#[cfg(test)]
mod tests {
    use super::{Protocol, count_models, describe_probe, resolve_secret};

    fn models_endpoint(url: &str) -> Result<String, String> {
        super::models_endpoint(url, Protocol::Responses)
    }

    #[test]
    fn protocol_paths_respect_existing_roots() {
        for (base, protocol, expected) in [
            ("https://host/v1/", Protocol::Chat, "https://host/v1/models"),
            ("https://host", Protocol::Claude, "https://host/v1/models"),
            (
                "https://host/relay/v1",
                Protocol::Claude,
                "https://host/relay/v1/models",
            ),
            (
                "https://host/v1",
                Protocol::Gemini,
                "https://host/v1beta/models",
            ),
            (
                "https://host/proxy/v1beta/",
                Protocol::Gemini,
                "https://host/proxy/v1beta/models",
            ),
        ] {
            assert_eq!(super::models_endpoint(base, protocol).unwrap(), expected)
        }
    }

    #[test]
    fn sends_protocol_headers_and_follows_only_local_pagination() {
        use std::io::{BufRead, BufReader, Write};
        for (protocol, header, page, first, second) in [
            (
                Protocol::Claude,
                "x-api-key: fixture",
                "after_id",
                r#"{"data":[{"id":"A"}],"has_more":true,"last_id":"A/B"}"#,
                r#"{"data":[{"id":"B"}]}"#,
            ),
            (
                Protocol::Gemini,
                "x-goog-api-key: fixture",
                "pageToken",
                r#"{"models":[{"name":"models/a"}],"nextPageToken":"A/B"}"#,
                r#"{"models":[{"name":"models/b"}]}"#,
            ),
            (
                Protocol::Chat,
                "authorization: bearer fixture",
                "after",
                r#"{"data":[{"id":"A"}],"has_more":true,"last_id":"A/B"}"#,
                r#"{"data":[{"id":"B"}]}"#,
            ),
        ] {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let base = format!("http://{}/v1", listener.local_addr().unwrap());
            let url = super::models_endpoint(&base, protocol).unwrap();
            let worker = std::thread::spawn(move || {
                for (i, body) in [first, second].iter().enumerate() {
                    let (mut stream, _) = listener.accept().unwrap();
                    stream.set_read_timeout(Some(super::PROBE_TIMEOUT)).unwrap();
                    let reader = BufReader::new(&stream);
                    let request = reader
                        .lines()
                        .map_while(Result::ok)
                        .take_while(|s| !s.is_empty())
                        .collect::<Vec<_>>();
                    assert!(request.iter().any(|s| s.eq_ignore_ascii_case(header)));
                    assert!(!request[0].contains("fixture"));
                    if i == 1 {
                        assert!(request[0].contains(&format!("?{page}=A%2FB ")))
                    }
                    write!(
                        stream,
                        "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
                        body.len(),
                        body
                    )
                    .unwrap();
                }
            });
            let report = tauri::async_runtime::block_on(super::fetch_directory(
                &super::client().unwrap(),
                url,
                "fixture",
                protocol,
                std::time::Instant::now(),
                &|_| panic!("unexpected supplement"),
            ))
            .unwrap();
            assert_eq!(report.models.len(), 2);
            worker.join().unwrap();
        }
    }

    #[test]
    fn builds_the_openai_compatible_models_endpoint() {
        assert_eq!(
            models_endpoint("https://api.deepseek.com").unwrap(),
            "https://api.deepseek.com/models"
        );
        assert_eq!(
            models_endpoint("  https://api.openai.com/v1/  ").unwrap(),
            "https://api.openai.com/v1/models"
        );
    }

    #[test]
    fn rejects_endpoints_that_cannot_carry_a_bearer_token() {
        for base_url in [
            "",
            "   ",
            "api.deepseek.com",
            "file:///C:/keys.txt",
            "ftp://host",
            "http://public.example.com",
            "https://user@example.invalid/v1",
            "https://example.invalid/v1?param=value",
            "https://example.invalid/v1#fragment",
        ] {
            assert!(
                models_endpoint(base_url).is_err(),
                "expected {base_url:?} to be rejected"
            );
        }
        assert!(models_endpoint("https://host/with space").is_err());
        assert_eq!(
            models_endpoint("http://127.0.0.1:8080/v1").unwrap(),
            "http://127.0.0.1:8080/v1/models"
        );
    }

    #[test]
    fn prefers_the_typed_secret_over_the_stored_one() {
        assert_eq!(
            resolve_secret(Some(" typed ".to_string()), || panic!("unexpected lookup")).unwrap(),
            "typed"
        );
        assert!(resolve_secret(None, || Err("missing".into())).is_err());
        assert!(resolve_secret(Some("  ".into()), || Err("wrong destination".into())).is_err());
    }

    #[test]
    fn counts_only_a_real_model_list() {
        assert_eq!(count_models(r#"{"data":[{"id":"a"},{"id":"b"}]}"#), Some(2));
        assert_eq!(count_models(r#"{"data":[]}"#), Some(0));
        assert_eq!(count_models(r#"{"error":{"message":"nope"}}"#), None);
        assert_eq!(count_models("not json"), None);
        for invalid in [
            r#"{"data":[{}]}"#,
            r#"{"data":[{"id":" "}]}"#,
            r#"{"error":"bad","data":[]}"#,
            r#"{"success":false,"data":[]}"#,
        ] {
            assert_eq!(count_models(invalid), None);
        }
    }

    #[test]
    fn explains_the_probe_outcome_without_leaking_headers() {
        assert!(describe_probe(200, Some(3)).contains("3 个模型"));
        assert!(describe_probe(401, None).contains("被拒绝"));
        assert!(describe_probe(404, None).contains("版本路径"));
        assert!(describe_probe(503, None).contains("503"));
        for status in [200, 429] {
            assert!(!describe_probe(status, None).contains("密钥可用"));
        }
    }
}
