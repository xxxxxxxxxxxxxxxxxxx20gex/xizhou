use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::sync::LazyLock;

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
    #[serde(
        default,
        rename = "replacementProtocols",
        skip_serializing_if = "Option::is_none"
    )]
    pub replacement_protocols: Option<Vec<Protocol>>,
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
            replacement_protocols: None,
            effort: None,
            source: None,
            google_auth: false,
            public_only: false,
        }
    }

    // The preferred protocol can be stored separately. Replacement options
    // are only menu choices until the user selects one.
    pub fn translated_protocols(&self) -> impl Iterator<Item = Protocol> + '_ {
        let preferred = (!self.protocols.contains(&self.protocol)).then_some(self.protocol);
        self.protocols
            .iter()
            .copied()
            .chain(preferred)
            .filter(|p| *p != Protocol::Responses)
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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Service {
    hosts: Vec<String>,
    workspace_domains: Vec<String>,
    pub catalog: String,
    #[serde(default)]
    pub paged_catalog: bool,
    pub paths: BTreeMap<String, String>,
}

// Only shipped service paths can replace a base path. Keep the configured host,
// workspace, and credential identity even when a different protocol is selected.
pub(crate) fn compatible_service(base: &str) -> Option<(&'static Service, &str)> {
    static SERVICES: LazyLock<BTreeMap<String, Service>> = LazyLock::new(|| {
        serde_json::from_str(include_str!(
            "../../../src/features/models/compatibleServices.json"
        ))
        .expect("invalid bundled service paths")
    });
    let root = base.trim_end_matches('/');
    let authority = root.strip_prefix("https://")?.split('/').next()?;
    let origin = &root[.."https://".len() + authority.len()];
    let path = &root[origin.len()..];
    let host = authority.to_ascii_lowercase();
    let service = SERVICES.values().find(|s| {
        s.hosts.contains(&host)
            || host.split_once('.').is_some_and(|(workspace, domain)| {
                !workspace.is_empty()
                    && workspace
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'-')
                    && s.workspace_domains.iter().any(|item| item == domain)
            })
    })?;
    let known = path.is_empty()
        || path == service.catalog
        || service.paths.values().any(|p| p == path)
        || service.paths["claude"].strip_suffix("/v1") == Some(path);
    known.then_some((service, origin))
}

pub(crate) fn responses_root(base: &str) -> String {
    if let Some((service, origin)) = compatible_service(base) {
        return format!("{origin}{}", service.paths["responses"]);
    }
    match base.trim_end_matches('/') {
        "https://api.deepseek.com/anthropic" | "https://api.deepseek.com/anthropic/v1" => {
            "https://api.deepseek.com".into()
        }
        "https://api.openai.com" => "https://api.openai.com/v1".into(),
        _ => base.into(),
    }
}

impl super::Channel {
    // A single slash lets Core match provider/model against its native metadata.
    pub fn route_prefix(&self, routed: bool) -> String {
        if routed {
            format!("xz-{}/", self.id)
        } else {
            String::new()
        }
    }

    pub fn needs_translation(&self) -> bool {
        matches!(&self.catalog, super::ChannelCatalog::Gateway { models }
            if models.iter().any(|r| r.protocol != Protocol::Responses || r.protocols.len() > 1))
    }
}
