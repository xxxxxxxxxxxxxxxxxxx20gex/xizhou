use super::category::{Category, Evidence, classify, endpoint_tool_only};
use crate::config::gateway::valid_id;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;

#[derive(Debug, Serialize, PartialEq, Eq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredModel {
    pub id: String,
    #[serde(skip)]
    has_chat: bool,
    pub category: Category,
    #[serde(skip)]
    evidence: Evidence,
    pub tool_only: bool,
    pub owner: Option<String>,
    pub google_auth: bool,
}

#[derive(Default)]
pub(super) struct Directory {
    pub models: Vec<DiscoveredModel>,
    indexes: HashMap<String, usize>,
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
    pub fn contains_secret(&self, key: &str) -> bool {
        self.models.iter().any(|model| {
            model.id.contains(key)
                || model
                    .owner
                    .as_ref()
                    .is_some_and(|owner| owner.contains(key))
        })
    }

    pub fn append(&mut self, body: &[u8]) -> Option<Option<String>> {
        let root: Value = serde_json::from_slice(body).ok()?;
        if !root["error"].is_null() || root["success"] == false {
            return None;
        }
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
            let field = if output.is_some() {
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
            let owner = item["vendor_id"]
                .as_u64()
                .and_then(|v| vendors.get(&v).cloned())
                .or_else(|| owner_label(&item["owned_by"]))
                .or_else(|| owner_label(&item["owner_by"]))
                .or_else(|| owner_label(&item["provider"]));
            let has_chat = super::category::has_chat_endpoint(item);
            let non_generative = field == "name"
                && item["supportedGenerationMethods"]
                    .as_array()
                    .is_some_and(|methods| {
                        !methods
                            .iter()
                            .any(|m| m == "generateContent" || m == "streamGenerateContent")
                    });
            let listed_capabilities = output.is_some()
                && item["capabilities"]
                    .as_array()
                    .is_some_and(|caps| !caps.is_empty());
            let (category, evidence, specialized) =
                classify(item, id, has_chat, non_generative || listed_capabilities);
            let tool_only = specialized || (non_generative && !has_chat);
            if let Some(index) = self.indexes.get(id) {
                let known = &mut self.models[*index];
                if evidence > known.evidence || (evidence == known.evidence && !tool_only) {
                    known.category = category;
                    known.evidence = evidence;
                    known.tool_only = tool_only;
                }
                known.has_chat |= has_chat;
                known.google_auth |= field == "name";
                if known.owner.is_none() {
                    known.owner = owner;
                }
                // Split endpoint rows describe the same capabilities as a single list.
                if known.evidence == Evidence::Endpoint {
                    known.tool_only = endpoint_tool_only(id, known.has_chat);
                }
            } else {
                if self.models.len() >= 1000 {
                    return None;
                }
                self.indexes.insert(id.into(), self.models.len());
                self.models.push(DiscoveredModel {
                    id: id.into(),
                    has_chat,
                    category,
                    evidence,
                    tool_only,
                    owner,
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
    fn separates_purpose_from_input_modalities_and_wire_protocols() {
        use Category::*;
        let mut list = Directory::default();
        list.append(r#"{"data":[
            {"id":"reader","architecture":{"input_modalities":["image","video"],"output_modalities":["text"]}},
            {"id":"artist","output_modalities":["text","image"],"supported_endpoint_types":["openai"]},
            {"id":"kling-custom-voice","tags":["语音合成"],"supported_endpoint_types":["openai"]},
            {"id":"clip","tags":"视频，文生视频","supported_endpoint_types":["openai"]},
            {"id":"org/gpt-image-2","supported_endpoint_types":["openai"]},
            {"id":"vec","type":"embedding"}, {"id":"unknown"},
            {"id":"audio-chat","output_modalities":["text","audio"]},
            {"id":"relay","supported_endpoint_types":["openai-video"]},
            {"id":"org/claude-test"}, {"id":"text-only","tags":"对话","type":"text"}
        ]}"#.as_bytes()).unwrap();
        let actual: Vec<_> = list
            .models
            .iter()
            .map(|m| (m.category, m.tool_only))
            .collect();
        assert_eq!(
            actual,
            [
                (Language, false),
                (Image, false),
                (Audio, true),
                (Video, true),
                (Image, true),
                (Other, true),
                (Other, false),
                (Language, false),
                (Video, true),
                (Language, false),
                (Language, false)
            ]
        );
        let row = serde_json::to_value(&list.models[1]).unwrap();
        assert_eq!(row["category"], "image");
        assert!(row.get("evidence").is_none());
        assert!(row.get("hasChat").is_none() && row.get("protocols").is_none());
    }

    #[test]
    fn identifies_specialized_names_and_mixed_chat_capabilities() {
        use Category::*;
        let mut list = Directory::default();
        list.append(
            br#"{"data":[
            {"id":"qwen3-asr-flash"}, {"id":"qwen-image-edit"}, {"id":"wan2.5-i2v-preview"},
            {"id":"wan2.5-t2i"}, {"id":"wanx2.1-t2v-plus"}, {"id":"qwen3-embedding-x"},
            {"id":"assistant","tags":["image","chat"]},
            {"id":"vl-reader","tags":["image","video"],"supported_endpoint_types":["chat"]},
            {"id":"mix","supported_endpoint_types":["image","openai"]},
            {"id":"omni","capabilities":["TG","VU","Realtime-Omni"]}
        ]}"#,
        )
        .unwrap();
        let actual: Vec<_> = list
            .models
            .iter()
            .map(|m| (m.category, m.tool_only))
            .collect();
        assert_eq!(
            actual,
            [
                (Audio, true),
                (Image, true),
                (Video, true),
                (Image, true),
                (Video, true),
                (Other, true),
                (Language, false),
                (Language, false),
                (Image, false),
                (Language, false)
            ]
        );
    }

    #[test]
    fn split_endpoints_match_one_row_regardless_of_page_order() {
        for id in ["mixed", "gpt-image-2"] {
            let mut combined = Directory::default();
            let row = |endpoints: &[&str]| {
                serde_json::json!({"data":[{"id":id,"supported_endpoint_types":endpoints}]})
                    .to_string()
            };
            combined
                .append(row(&["image", "openai"]).as_bytes())
                .unwrap();
            for pages in [["image", "openai"], ["openai", "image"]] {
                let mut list = Directory::default();
                for endpoint in pages {
                    list.append(row(&[endpoint]).as_bytes()).unwrap();
                }
                assert_eq!(list.models, combined.models);
            }
        }
    }

    #[test]
    fn chat_capabilities_do_not_depend_on_modality_order() {
        let mut list = Directory::default();
        list.append(
            br#"{"data":[
            {"id":"reader","capabilities":["chat","image"]},
            {"id":"reader-2","capabilities":["image","chat"]},
            {"id":"writer","capabilities":["text-generation","video"]},
            {"id":"generator","capabilities":["IG","VU"]}
        ]}"#,
        )
        .unwrap();
        for item in &list.models[..3] {
            assert_eq!(item.category, Category::Language);
            assert!(!item.tool_only);
        }
        assert!(list.models[3].tool_only);
    }

    #[test]
    fn modality_hints_do_not_disable_advertised_chat() {
        let mut list = Directory::default();
        list.append(br#"{"models":[
            {"name":"models/reader","supportedGenerationMethods":["generateContent"],"tags":["image"]},
            {"slug":"writer","tags":["audio"]},
            {"name":"models/embed","supportedGenerationMethods":["embedContent"],"tags":["image"]},
            {"name":"models/artist","supported_endpoint_types":["image"]}
        ]}"#).unwrap();
        list.append(
            br#"{"data":[
            {"id":"vision","supported_endpoint_types":["chat"],"capabilities":["image"]},
            {"id":"art","supported_endpoint_types":["chat"],"capabilities":["image-generation"]}
        ]}"#,
        )
        .unwrap();
        let tool_only: Vec<_> = list.models.iter().map(|model| model.tool_only).collect();
        assert_eq!(tool_only, [false, false, true, true, false, true]);
    }

    #[test]
    fn merges_duplicate_categories_without_exposing_routing_hints() {
        let mut list = Directory::default();
        assert_eq!(list.append(br#"{"data":[{"id":"AbC","supported_endpoint_types":["openai"]},{"id":"abc"}],"has_more":true,"last_id":"abc"}"#),Some(Some("abc".into())));
        list.append(br#"{"data":[{"id":"AbC","type":"video"},{"id":"AbC"},{"id":"gpt-image-2","supported_endpoint_types":["openai"]}]}"#).unwrap();
        assert_eq!(list.models.len(), 3);
        assert_eq!(list.models[0].category, Category::Video);
        assert!(list.models[0].tool_only && list.models[2].tool_only);
        assert!(!list.models[1].tool_only);
        assert!(list.append(br#"{"data":[{"id":" "}]}"#).is_none());
    }

    #[test]
    fn leaves_protocol_choice_to_the_client_for_id_only_and_conflicting_directories() {
        let mut list = Directory::default();
        list.append(br#"{"data":[{"id":"gpt-6-astra"},{"id":"gpt-6.3-astra","supported_endpoint_types":["openai"]}]}"#).unwrap();
        for model in &list.models {
            assert_eq!(model.category, Category::Language);
            assert!(!model.tool_only);
            let row = serde_json::to_value(model).unwrap();
            assert!(row.get("protocols").is_none() && row.get("catalogProtocol").is_none());
        }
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
        assert_eq!(list.models[0].category, Category::Language);
        assert_eq!(list.models[1].category, Category::Image);
        assert!(!list.models[2].google_auth);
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
        let token=list.append(br#"{"models":[{"name":"models/gemini-test","supportedGenerationMethods":["generateContent"]},{"name":"models/emb","supportedGenerationMethods":["embedContent"]},{"name":"models/imagen-4","supportedGenerationMethods":["predict"]}],"nextPageToken":"next"}"#);
        assert_eq!(token, Some(Some("next".into())));
        assert_eq!(list.models[0].id, "gpt-example");
        assert_eq!(list.models[1].id, "models/gemini-test");
        assert!(list.models[1].google_auth);
        assert!(list.models[2].tool_only && list.models[3].tool_only);
        assert_eq!(list.models[2].category, Category::Other);
        assert_eq!(list.models[3].category, Category::Image);
    }
}
