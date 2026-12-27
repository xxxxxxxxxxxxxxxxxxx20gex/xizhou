use super::*;
use std::io::{BufRead, BufReader, Write};

fn probe(replies: &[(u16, &str)]) -> (ChannelProbeReport, Vec<String>) {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}/relay/v1/", listener.local_addr().unwrap());
    std::thread::scope(|scope| {
        let worker = scope.spawn(move || {
            let mut requests = vec![];
            for (status, body) in replies {
                let (mut stream, _) = listener.accept().unwrap();
                stream.set_read_timeout(Some(PROBE_TIMEOUT)).unwrap();
                let request = BufReader::new(&stream)
                    .lines()
                    .map_while(Result::ok)
                    .take_while(|line| !line.is_empty())
                    .collect::<Vec<_>>()
                    .join("\n");
                requests.push(request.to_ascii_lowercase());
                write!(
                    stream,
                    "HTTP/1.1 {status} Test\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",
                    body.len(),
                    body
                )
                .unwrap();
            }
            requests
        });
        let report = tauri::async_runtime::block_on(discover(&base, "fixture-key")).unwrap();
        assert!(
            !serde_json::to_string(&report.models)
                .unwrap()
                .contains("fixture-key")
        );
        (report, worker.join().unwrap())
    })
}

#[test]
fn uses_only_authenticated_models_and_reuses_the_connection() {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}/v1", listener.local_addr().unwrap());
    let worker = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(3)))
            .unwrap();
        let mut reader = BufReader::new(stream.try_clone().unwrap());
        for (index, body) in [
            r#"{"data":[{"id":"gpt-a","supported_endpoint_types":["responses"]}]}"#,
            r#"{"data":[{"id":"second"}]}"#,
        ]
        .iter()
        .enumerate()
        {
            let headers = (&mut reader)
                .lines()
                .map_while(Result::ok)
                .take_while(|line| !line.is_empty())
                .collect::<Vec<_>>()
                .join("\n")
                .to_ascii_lowercase();
            assert!(headers.starts_with("get /v1/models "));
            let key = if index == 0 { "fixture-a" } else { "fixture-b" };
            assert!(headers.contains(&format!("authorization: bearer {key}")));
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{}",
                body.len(),
                body
            )
            .unwrap();
        }
    });
    for (key, id) in [("fixture-a", "gpt-a"), ("fixture-b", "second")] {
        let report = tauri::async_runtime::block_on(discover(&base, key)).unwrap();
        assert_eq!(report.model_count, Some(1));
        assert_eq!(report.models[0].id, id);
    }
    worker.join().unwrap();
}

#[test]
fn never_returns_a_directory_echoing_the_key() {
    for row in [
        r#"{"id":"fixture-key","supported_endpoint_types":["chat"]}"#,
        r#"{"id":"A","owned_by":"fixture-key","supported_endpoint_types":["chat"]}"#,
    ] {
        let (report, requests) = probe(&[(200, &format!(r#"{{"data":[{row}]}}"#)), (429, "")]);
        assert!(!requests.iter().any(|r| r.contains("/api/pricing")));
        assert!(report.models.is_empty());
    }
}

#[test]
fn native_fallback_preserves_alias_and_stops_on_success_or_rate_limit() {
    let (report, requests) = probe(&[(401, ""), (200, r#"{"data":[{"id":"custom"}]}"#)]);
    assert_eq!(report.models[0].id, "custom");
    assert!(requests[1].contains("x-api-key: fixture-key"));
    let (report, requests) = probe(&[
        (404, ""),
        (404, ""),
        (200, r#"{"models":[{"name":"models/Flash"}]}"#),
    ]);
    assert!(requests[2].starts_with("get /relay/v1beta/models "));
    assert!(requests[2].contains("x-goog-api-key: fixture-key"));
    assert!(report.models[0].google_auth);
    let (report, _) = probe(&[(429, "")]);
    assert_eq!(report.status, 429);
}

#[test]
fn compatibility_catalogs_keep_their_own_path_and_auth_scheme() {
    for (root, protocol, path) in [
        (
            "https://generativelanguage.googleapis.com/v1beta/openai",
            Protocol::Chat,
            "/v1beta/openai/models",
        ),
        (
            "https://generativelanguage.googleapis.com",
            Protocol::Gemini,
            "/v1beta/models",
        ),
        (
            "https://api.deepseek.com/anthropic",
            Protocol::Responses,
            "/models",
        ),
        ("https://api.deepseek.com", Protocol::Responses, "/models"),
        (
            "https://open.bigmodel.cn/api/anthropic",
            Protocol::Chat,
            "/api/paas/v4/models",
        ),
        (
            "https://open.bigmodel.cn/api/v1",
            Protocol::Chat,
            "/api/paas/v4/models",
        ),
        (
            "https://open.bigmodel.cn/api/coding/paas/v4",
            Protocol::Responses,
            "/api/coding/paas/v4/models",
        ),
        (
            "https://dashscope-intl.aliyuncs.com/apps/anthropic/v1",
            Protocol::Chat,
            "/api/v1/models",
        ),
        (
            "https://ws-test.cn-beijing.maas.aliyuncs.com/compatible-mode/v1",
            Protocol::Chat,
            "/api/v1/models",
        ),
        (
            "https://other.example/apps/anthropic",
            Protocol::Responses,
            "/apps/anthropic/models",
        ),
        ("https://api.openai.com", Protocol::Responses, "/v1/models"),
        (
            "https://example.test/anthropic",
            Protocol::Responses,
            "/anthropic/models",
        ),
    ] {
        let (catalog, actual) = directory_target(root);
        assert_eq!(actual, protocol);
        let endpoint = reqwest::Url::parse(&models_endpoint(&catalog, actual).unwrap()).unwrap();
        assert_eq!(endpoint.path(), path);
    }
}
