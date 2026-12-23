use crate::config::gateway::{Protocol, valid_id};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;

#[derive(Debug, Serialize, PartialEq, Eq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredModel {
    pub id: String,
    pub protocols: Vec<Protocol>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub catalog_protocol: Option<Protocol>,
    pub tool_only: bool,
    pub owner: Option<String>,
    pub public_only: bool,
    pub google_auth: bool,
}

#[derive(Default)]
pub(super) struct Directory {
    pub models: Vec<DiscoveredModel>,
    pub has_endpoint_hints: bool,
    indexes: HashMap<String, usize>,
}

fn endpoint(hint: &str) -> Option<Protocol> {
    match hint.trim().to_ascii_lowercase().as_str() {
        "openai-response" | "openai-responses" | "responses" | "/responses" | "/v1/responses" => {
            Some(Protocol::Responses)
        }
        "openai"
        | "openai-chat"
        | "openai-chat-completions"
        | "chat"
        | "chat-completions"
        | "/chat/completions"
        | "/v1/chat/completions" => Some(Protocol::Chat),
        "anthropic" | "anthropic-messages" | "claude" | "messages" | "/messages"
        | "/v1/messages" => Some(Protocol::Claude),
        "gemini" | "gemini-generate-content" | "generatecontent" | "streamgeneratecontent" => {
            Some(Protocol::Gemini)
        }
        _ => None,
    }
}

fn is_specialized(item: &Value, id: &str) -> bool {
    let lower = id.to_ascii_lowercase();
    let name = lower.rsplit('/').next().unwrap_or(&lower);
    let tags = item["tags"].as_str().unwrap_or_default();
    matches!(
        item["type"].as_str(),
        Some("image" | "video" | "audio" | "embedding" | "rerank")
    ) || tags.split([',', '，']).any(|tag| {
        matches!(
            tag.trim(),
            "生图"
                | "视频生成"
                | "文本向量"
                | "语音合成"
                | "语音识别"
                | "音色定制"
                | "网络搜索"
                | "网页提取"
        )
    }) || [
        "gpt-image-",
        "text-embedding-",
        "dall-e-",
        "whisper-",
        "tts-",
        "topaz-",
        "happywan",
        "kling-",
        "magi-2",
        "doubao-seedance-",
        "doubao-seed-audio-",
        "gemini-nano-banana-",
    ]
    .iter()
    .any(|prefix| name.starts_with(prefix))
        || (name.starts_with("gemini-") && name.contains("-image"))
        || (name.starts_with("wan") && name.contains("-video"))
}

fn owner_label(value: &Value) -> Option<String> {
    value
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 80 && !s.chars().any(char::is_control))
        .map(String::from)
}

// Never import remote descriptions, instructions, permissions or tool schemas.
impl Directory {
    pub fn append(&mut self, body: &[u8]) -> Option<Option<String>> {
        let root: Value = serde_json::from_slice(body).ok()?;
        if !root["error"].is_null() || root["success"] == false {
            return None;
        }
        self.parse(&root, false)
    }

    pub fn supplement(&mut self, body: &[u8]) -> Option<()> {
        let root: Value = serde_json::from_slice(body).ok()?;
        if root["success"] != true || !root["error"].is_null() {
            return None;
        }
        let mut public = Self::default();
        public.parse(&root, true)?;
        for item in public.models {
            if let Some(index) = self.indexes.get(&item.id) {
                let existing = &mut self.models[*index];
                if existing.protocols.is_empty() {
                    existing.protocols = item.protocols;
                    existing.tool_only |= item.tool_only;
                }
                if existing.owner.is_none() {
                    existing.owner = item.owner;
                }
            } else if self.models.len() < 1000 {
                self.indexes.insert(item.id.clone(), self.models.len());
                self.models.push(item);
            } else {
                return None;
            }
        }
        Some(())
    }

    fn parse(&mut self, root: &Value, public: bool) -> Option<Option<String>> {
        let vendors: HashMap<_, _> = root["vendors"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| Some((v["id"].as_u64()?, owner_label(&v["name"])?)))
            .collect();
        let data = root.get("data").filter(|v| v.is_array());
        let output = root.get("output").filter(|v| v["models"].is_array());
        let items = output
            .map(|v| &v["models"])
            .or(data)
            .or_else(|| root.get("models"))?
            .as_array()?;
        if items.len() > 1000 {
            return None;
        }
        let mut valid = items.is_empty();
        for item in items {
            let field = if public {
                "model_name"
            } else if output.is_some() {
                "model"
            } else if data.is_some() {
                "id"
            } else if item["slug"].is_string() {
                "slug"
            } else {
                "name"
            };
            let Some(id) = item[field].as_str().filter(|id| valid_id(id)) else {
                continue;
            };
            valid = true;
            self.has_endpoint_hints |= item["supported_endpoint_types"].is_array();
            let owner = item["vendor_id"]
                .as_u64()
                .and_then(|v| vendors.get(&v).cloned())
                .or_else(|| owner_label(&item["owned_by"]))
                .or_else(|| owner_label(&item["owner_by"]))
                .or_else(|| owner_label(&item["provider"]));
            let mut protocols = Vec::new();
            let mut catalog_protocol = (field == "slug").then_some(Protocol::Responses);
            let mut media = output.is_some()
                && item["capabilities"].as_array().is_some_and(|caps| {
                    !caps.is_empty() && !caps.iter().any(|value| value == "TG")
                });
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
                        | "deepseek-tools-search"
                        | "deepseek-tools-fetch"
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
                    catalog_protocol = Some(Protocol::Gemini);
                } else {
                    media = true
                }
            }
            let tool_only = is_specialized(item, id) || (media && protocols.is_empty());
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
                    catalog_protocol,
                    tool_only,
                    owner,
                    public_only: public,
                    google_auth: field == "name",
                });
            }
        }
        if !valid {
            return None;
        }
        if let Some(output) = output {
            let page = output["page_no"].as_u64()?;
            let size = output["page_size"].as_u64()?;
            let total = output["total"].as_u64()?;
            return Some(
                (!items.is_empty() && size > 0 && page.checked_mul(size)? < total)
                    .then(|| (page + 1).to_string()),
            );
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
    fn public_catalog_enriches_but_cannot_override_key_protocols() {
        let mut list = Directory::default();
        list.append(br#"{"data":[{"id":"a","supported_endpoint_types":["responses"]}]}"#)
            .unwrap();
        list.supplement(
            br#"{"success":true,"vendors":[{"id":1,"name":"Vendor"}],"data":[
            {"model_name":"a","vendor_id":1,"supported_endpoint_types":["openai"]},
            {"model_name":"A","supported_endpoint_types":["anthropic","openai"]},
            {"model_name":"gemini-3-pro-image","supported_endpoint_types":["gemini","openai"]},{}
        ]}"#,
        )
        .unwrap();
        assert_eq!(list.models.len(), 3);
        assert!(!list.models[0].public_only);
        assert_eq!(list.models[0].protocols, [Protocol::Responses]);
        assert_eq!(list.models[0].owner.as_deref(), Some("Vendor"));
        assert!(list.models[1].public_only && list.models[2].tool_only);
        assert_eq!(list.models[1].protocols, [Protocol::Claude, Protocol::Chat]);
        assert!(list.supplement(br#"{"success":false,"data":[]}"#).is_none());
    }

    #[test]
    fn public_metadata_only_classifies_entries_without_key_protocols() {
        let mut list = Directory::default();
        list.append(
            br#"{"data":[{"id":"text","supported_endpoint_types":["messages"]},{"id":"art"}]}"#,
        )
        .unwrap();
        list.supplement(
            br#"{"success":true,"data":[
            {"model_name":"text","supported_endpoint_types":["image-generation"]},
            {"model_name":"art","supported_endpoint_types":["image-generation"]}
        ]}"#,
        )
        .unwrap();
        assert!(!list.models[0].tool_only);
        assert!(list.models[1].tool_only);
    }

    #[test]
    fn normalizes_unversioned_protocol_paths_and_deduplicates() {
        let mut list = Directory::default();
        list.append(br#"{"data":[{"id":"alias","supported_endpoint_types":["/responses","/messages","/chat/completions","/v1/messages"]}]}"#).unwrap();
        assert_eq!(
            list.models[0].protocols,
            [Protocol::Responses, Protocol::Claude, Protocol::Chat]
        );
    }

    #[test]
    fn separates_directory_format_from_advertised_inference_endpoints() {
        let mut list = Directory::default();
        list.append(br#"{"models":[{"name":"models/demo","supported_endpoint_types":["openai-chat-completions","anthropic-messages","gemini-generate-content","gemini"]}]}"#).unwrap();
        assert_eq!(list.models[0].catalog_protocol, Some(Protocol::Gemini));
        assert_eq!(
            list.models[0].protocols,
            [Protocol::Chat, Protocol::Claude, Protocol::Gemini]
        );
    }

    #[test]
    fn model_studio_pages_use_model_ids_not_display_names() {
        let mut list = Directory::default();
        assert_eq!(list.append(br#"{"success":true,"output":{"total":3,"page_no":1,"page_size":2,
            "models":[{"model":"qwen4-max","name":"Qwen4-Max","provider":"qwen","capabilities":["TG","VU"]},
            {"model":"art","capabilities":["IG"]}]}}"#), Some(Some("2".into())));
        assert_eq!(
            list.append(
                br#"{"output":{"total":3,"page_no":2,"page_size":2,
            "models":[{"model":"glm-5.3","provider":"zhipu-ai"}]}}"#
            ),
            Some(None)
        );
        assert_eq!(list.models[0].id, "qwen4-max");
        assert_eq!(list.models[0].owner.as_deref(), Some("qwen"));
        assert!(!list.models[0].tool_only);
        assert!(list.models[1].tool_only);
        assert!(!list.models[2].google_auth);
        assert!(list.models[2].protocols.is_empty());
    }

    #[test]
    fn only_tool_endpoints_cannot_be_selected_as_conversation_models() {
        let mut list = Directory::default();
        list.append(br#"{"data":[{"id":"deepseek-search","supported_endpoint_types":["deepseek-tools-search"]},
            {"id":"deepseek-fetch","supported_endpoint_types":["deepseek-tools-fetch"]},
            {"id":"deepseek-flash","supported_endpoint_types":["deepseek-tools-search","openai"]}]}"#).unwrap();
        assert!(list.models[0].tool_only && list.models[1].tool_only);
        assert!(!list.models[2].tool_only);
    }

    #[test]
    fn reads_codex_and_gemini_catalogs() {
        let mut list = Directory::default();
        list.append(br#"{"models":[{"slug":"gpt-example"}]}"#)
            .unwrap();
        let token=list.append(br#"{"models":[{"name":"models/gemini-test","supportedGenerationMethods":["generateContent"]},{"name":"models/emb","supportedGenerationMethods":["embedContent"]}],"nextPageToken":"next"}"#);
        assert_eq!(token, Some(Some("next".into())));
        assert_eq!(list.models[0].catalog_protocol, Some(Protocol::Responses));
        assert_eq!(list.models[1].id, "models/gemini-test");
        assert_eq!(list.models[1].catalog_protocol, Some(Protocol::Gemini));
        assert!(list.models[2].tool_only);
    }
}
