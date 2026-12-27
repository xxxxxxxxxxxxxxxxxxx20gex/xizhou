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
        let report = tauri::async_runtime::block_on(discover(&base, "fixture-key", |models| {
            assert!(
                !serde_json::to_string(models)
                    .unwrap()
                    .contains("fixture-key")
            );
        }))
        .unwrap();
        (report, worker.join().unwrap())
    })
}

#[test]
fn supplement_is_anonymous_local_and_optional() {
    let private = r#"{"data":[{"id":"gpt-a","supported_endpoint_types":["OpenAI-Response"]}]}"#;
    for (status, body, count) in [
        (
            200,
            r#"{"success":true,"data":[{"model_name":"Claude","supported_endpoint_types":["Anthropic"]}]}"#,
            2,
        ),
        (
            200,
            r#"{"success":true,"data":[{"model_name":"other","owned_by":"fixture-key"}]}"#,
            1,
        ),
        (404, "", 1),
        (200, "<html>no directory</html>", 1),
    ] {
        let (report, requests) = probe(&[(200, private), (status, body)]);
        assert!(requests[0].starts_with("get /relay/v1/models "));
        assert!(requests[0].contains("authorization: bearer fixture-key"));
        assert!(requests[1].starts_with("get /relay/api/pricing "));
        assert!(!requests[1].contains("fixture-key") && !requests[1].contains("authorization"));
        assert_eq!(report.model_count, Some(count));
        assert_eq!(report.models[0].protocols, [Protocol::Responses]);
        if count == 2 {
            assert!(report.models[1].public_only);
            assert_eq!(report.models[1].protocols, [Protocol::Claude]);
        }
    }
}

#[test]
fn shows_primary_before_the_anonymous_lookup_and_reuses_the_connection() {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}/v1", listener.local_addr().unwrap());
    let (ready, preview) = std::sync::mpsc::channel();
    let worker = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(3)))
            .unwrap();
        let mut reader = BufReader::new(stream.try_clone().unwrap());
        for (index, body) in [
            r#"{"data":[{"id":"gpt-a","supported_endpoint_types":["responses"]}]}"#,
            r#"{"success":true,"data":[{"model_name":"second"}]}"#,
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
            match index {
                0 => assert!(headers.contains("authorization: bearer fixture-a")),
                1 => {
                    assert!(headers.starts_with("get /api/pricing "));
                    assert!(!headers.contains("authorization") && !headers.contains("fixture-a"));
                    assert_eq!(
                        preview.recv_timeout(Duration::from_secs(2)).unwrap(),
                        "gpt-a"
                    );
                }
                _ => {
                    assert!(headers.contains("authorization: bearer fixture-b"));
                    assert!(!headers.contains("fixture-a"));
                }
            }
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{}",
                body.len(),
                body
            )
            .unwrap();
        }
    });
    let report = tauri::async_runtime::block_on(discover(&base, "fixture-a", |items| {
        assert_eq!(items.len(), 1);
        ready.send(items[0].id.clone()).unwrap();
    }))
    .unwrap();
    assert_eq!(report.model_count, Some(2));
    let next =
        tauri::async_runtime::block_on(discover(&base, "fixture-b", |_| unreachable!())).unwrap();
    assert_eq!(next.model_count, Some(1));
    worker.join().unwrap();
}

#[test]
fn never_previews_a_directory_echoing_the_key() {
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
    assert_eq!(report.models[0].catalog_protocol, Some(Protocol::Claude));
    assert!(report.models[0].protocols.is_empty());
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
