use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Protocol {
    Responses,
    Chat,
    Claude,
    Gemini,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RouteSource {
    Directory,
    Connection,
    Manual,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct ModelRoute {
    pub id: String,
    pub protocol: Protocol,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub protocols: Vec<Protocol>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<RouteSource>,
    #[serde(
        default,
        rename = "googleAuth",
        skip_serializing_if = "std::ops::Not::not"
    )]
    pub google_auth: bool,
    #[serde(
        default,
        rename = "publicOnly",
        skip_serializing_if = "std::ops::Not::not"
    )]
    pub public_only: bool,
}

impl ModelRoute {
    pub fn new(id: String, protocol: Protocol) -> Self {
        Self {
            id,
            protocol,
            protocols: Vec::new(),
            effort: None,
            source: None,
            google_auth: false,
            public_only: false,
        }
    }
}

pub fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 256 && id.trim() == id && !id.chars().any(char::is_control)
}

pub fn validate(routes: &[ModelRoute]) -> Result<(), String> {
    let mut seen = HashSet::new();
    if routes.is_empty()
        || routes.len() > 1000
        || routes
            .iter()
            .any(|r| !valid_id(&r.id) || !seen.insert(&r.id))
    {
        return Err("请选择 1–1000 个不同的对话模型，检查模型 ID 是否有效。".into());
    }
    for route in routes
        .iter()
        .filter(|r| r.protocol == Protocol::Gemini || r.protocols.contains(&Protocol::Gemini))
    {
        let name = route.id.strip_prefix("models/").unwrap_or(&route.id);
        if matches!(name, "" | "." | "..") || name.contains(['/', '\\', ':', '?', '#', '%']) {
            return Err("Gemini 模型 ID 必须是单个模型名称或 models/名称。".into());
        }
    }
    Ok(())
}

// Catalog and OpenAI-format traffic share a root even when the user pasted
// the official DeepSeek Messages URL. Keep the saved credential identity intact.
pub(crate) fn openai_root(base: &str) -> &str {
    match base.trim_end_matches('/') {
        "https://api.deepseek.com/anthropic" | "https://api.deepseek.com/anthropic/v1" => {
            "https://api.deepseek.com"
        }
        "https://api.openai.com" => "https://api.openai.com/v1",
        _ => base,
    }
}

impl super::Channel {
    pub fn needs_translation(&self) -> bool {
        matches!(&self.catalog, super::ChannelCatalog::Gateway { models }
            if models.iter().any(|r| r.protocol != Protocol::Responses || r.protocols.len() > 1))
    }
}
