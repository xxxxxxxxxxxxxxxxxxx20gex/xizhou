use regex::Regex;
use std::sync::LazyLock;

static ANSI: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\x1b\[[0-?]*[ -/]*[@-~]").unwrap());
static SENSITIVE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r#"(?ix)\b(?:bearer|basic)\s+\S+"#,
        r#"|\b(?:authorization|proxy-authorization|cookie|set-cookie|(?:x-)?api[_-]?key|x-goog-api-key|(?:access[_-]?|refresh[_-]?|id[_-]?)?token|client[_-]?secret|password|xizhou_key_\w+|cs_mcp_\w+)["']?\s*[:=]"#,
        r#"|[?&](?:key|sig|signature|x-amz-signature)="#,
        r#"|https?://[^/\s@]+:[^/\s@]+@"#,
        r#"|\b(?:sk-|gh[pousr]_|github_pat_|cfast_)[a-z0-9_-]{12,}"#,
    )).unwrap()
});

// Discard the whole sensitive line before IPC, including any quoted or multi-part value.
pub(super) fn redact<'a>(line: &str, mut secrets: impl Iterator<Item = &'a str>) -> String {
    let line = ANSI.replace_all(line, "");
    if SENSITIVE.is_match(&line) || secrets.any(|key| !key.is_empty() && line.contains(key)) {
        return "（已隐藏含凭据的诊断信息）".into();
    }
    line.into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hides_credentials_before_forwarding_and_keeps_ordinary_diagnostics() {
        let mut url = reqwest::Url::parse("https://example.test").unwrap();
        url.set_username("fixture").unwrap();
        url.set_password(Some("mock")).unwrap();
        for line in [
            "WARN before fixture-secret after",
            "WARN fixture-\x1b[0msecret",
            "Authorization: Bearer mock",
            "Token refresh failed for Bearer abc",
            r#"{"apiKey":"opaque"}"#,
            r#"x-goog-api-key: "a b""#,
            url.as_str(),
            "https://example.test/api?access_token=mock",
            "CS_MCP_1122=value",
            "XIZHOU_KEY_NATIVE_TEST=value",
            "Cookie: a=some; b=other",
        ] {
            assert_eq!(
                redact(line, ["fixture-secret"].into_iter()),
                "（已隐藏含凭据的诊断信息）"
            );
        }
        assert_eq!(
            redact(
                "\x1b[31mHTTP 429: token limit exceeded\x1b[0m",
                std::iter::empty()
            ),
            "HTTP 429: token limit exceeded"
        );
    }
}
