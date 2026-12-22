use crate::config::gateway::{Protocol, valid_id};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;

#[derive(Debug, Serialize, PartialEq, Eq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredModel {
    pub id: String,
    pub protocols: Vec<Protocol>,
    pub tool_only: bool,
}

#[derive(Default)]
pub(super) struct Directory {
    pub models: Vec<DiscoveredModel>,
    indexes: HashMap<String, usize>,
}

fn endpoint(hint: &str) -> Option<Protocol> {
    match hint {
        "openai-response" | "openai-responses" | "responses" | "/v1/responses" => {
            Some(Protocol::Responses)
        }
        "openai" | "chat" | "chat-completions" | "/v1/chat/completions" => Some(Protocol::Chat),
        "anthropic" | "claude" | "messages" | "/v1/messages" => Some(Protocol::Claude),
        "gemini" | "generateContent" | "streamGenerateContent" => Some(Protocol::Gemini),
        _ => None,
    }
}

// Never import remote descriptions, instructions, permissions or tool schemas.
impl Directory {
    pub fn append(&mut self, body: &[u8]) -> Option<Option<String>> {
        let root: Value = serde_json::from_slice(body).ok()?;
        if !root["error"].is_null() || root["success"] == false {
            return None;
        }
        let data = root.get("data");
        let items = data.or_else(|| root.get("models"))?.as_array()?;
        if items.len() > 1000 {
            return None;
        }
        for item in items {
            let field = if data.is_some() {
                "id"
            } else if item["slug"].is_string() {
                "slug"
            } else {
                "name"
            };
            let id = item[field].as_str()?;
            if !valid_id(id) {
                return None;
            }
            let mut protocols = Vec::new();
            if field == "slug" {
                protocols.push(Protocol::Responses)
            }
            let mut media = false;
            for hint in item["supported_endpoint_types"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
            {
                if let Some(protocol) = endpoint(hint) {
                    if !protocols.contains(&protocol) {
                        protocols.push(protocol)
                    }
                } else if matches!(
                    hint,
                    "image-generation"
                        | "image"
                        | "images"
                        | "embeddings"
                        | "audio"
                        | "video"
                        | "rerank"
                ) {
                    media = true;
                }
            }
            if field == "name" {
                let methods = item["supportedGenerationMethods"].as_array();
                if methods.is_none_or(|list| {
                    list.iter()
                        .any(|m| m == "generateContent" || m == "streamGenerateContent")
                }) {
                    protocols = vec![Protocol::Gemini]
                } else {
                    media = true
                }
            }
            let tool_only = matches!(
                item["type"].as_str(),
                Some("image" | "video" | "audio" | "embedding" | "rerank")
            ) || (media && protocols.is_empty())
                || [
                    "gpt-image-",
                    "text-embedding-",
                    "dall-e-",
                    "whisper-",
                    "tts-",
                ]
                .iter()
                .any(|prefix| id.starts_with(prefix));
            if let Some(index) = self.indexes.get(id) {
                let known = &mut self.models[*index];
                known.tool_only &= tool_only;
                for p in protocols {
                    if !known.protocols.contains(&p) {
                        known.protocols.push(p)
                    }
                }
            } else {
                if self.models.len() >= 1000 {
                    return None;
                }
                self.indexes.insert(id.into(), self.models.len());
                self.models.push(DiscoveredModel {
                    id: id.into(),
                    protocols,
                    tool_only,
                });
            }
        }
        let next = if root["has_more"] == true {
            Some(
                root["last_id"]
                    .as_str()
                    .or_else(|| items.last()?["id"].as_str())?,
            )
        } else {
            root["nextPageToken"].as_str().filter(|s| !s.is_empty())
        };
        Some(next.map(str::to_string))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn page_merge_preserves_protocols_alias_case_and_tool_boundaries() {
        let mut list = Directory::default();
        assert_eq!(list.append(br#"{"data":[{"id":"AbC","supported_endpoint_types":["openai","openai-response"]},{"id":"abc"}],"has_more":true,"last_id":"abc"}"#),Some(Some("abc".into())));
        assert_eq!(list.append(br#"{"data":[{"id":"AbC","supported_endpoint_types":["claude","openai"]},{"id":"gpt-image-2","supported_endpoint_types":["openai"]}]}"#),Some(None));
        assert_eq!(list.models.len(), 3);
        assert_eq!(
            list.models[0].protocols,
            vec![Protocol::Chat, Protocol::Responses, Protocol::Claude]
        );
        assert!(list.models[1].protocols.is_empty());
        assert!(list.models[2].tool_only);
        assert!(list.append(br#"{"data":[{"id":" "}]}"#).is_none());
    }
    #[test]
    fn reads_codex_and_gemini_catalogs() {
        let mut list = Directory::default();
        list.append(br#"{"models":[{"slug":"gpt-example"}]}"#)
            .unwrap();
        let token=list.append(br#"{"models":[{"name":"models/gemini-test","supportedGenerationMethods":["generateContent"]},{"name":"models/emb","supportedGenerationMethods":["embedContent"]}],"nextPageToken":"next"}"#);
        assert_eq!(token, Some(Some("next".into())));
        assert_eq!(list.models[0].protocols, vec![Protocol::Responses]);
        assert_eq!(list.models[1].id, "models/gemini-test");
        assert_eq!(list.models[1].protocols, vec![Protocol::Gemini]);
        assert!(list.models[2].tool_only);
    }
}
