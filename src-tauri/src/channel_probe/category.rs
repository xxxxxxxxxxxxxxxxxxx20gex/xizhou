use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Serialize, PartialEq, Eq, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub enum Category {
    Language,
    Image,
    Video,
    Audio,
    Other,
}

// Keep the strongest classification when pages contain duplicate IDs.
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord, Clone, Copy)]
pub(super) enum Evidence {
    Unknown,
    Protocol,
    Name,
    Endpoint,
    Metadata,
    Declared,
}

fn kind(value: &str) -> Option<Category> {
    use Category::*;
    match value.trim().to_ascii_lowercase().as_str() {
        "language" | "text" | "llm" | "chat" | "text-generation" | "对话" | "大语言"
        | "文本生成" => Some(Language),
        "image" | "图片" | "image-generation" | "text-to-image" | "image-to-image" | "生图"
        | "图片生成" | "文生图" | "图生图" => Some(Image),
        "video" | "视频" | "video-generation" | "text-to-video" | "image-to-video" | "视频生成"
        | "文生视频" | "图生视频" => Some(Video),
        "audio" | "音频" | "speech" | "tts" | "asr" | "text-to-speech" | "speech-to-text"
        | "语音合成" | "语音识别" | "音色定制" | "音频生成" => Some(Audio),
        "embedding" | "embeddings" | "rerank" | "reranking" | "moderation" | "文本向量"
        | "向量" | "重排序" | "网络搜索" | "网页提取" => Some(Other),
        _ => None,
    }
}

// Bare modality hints can describe inputs, unlike explicit generation capabilities.
fn hint_kind(value: &str, has_chat: bool) -> Option<Category> {
    match value.trim().to_ascii_lowercase().as_str() {
        "图片" | "视频" | "音频" | "image" | "video" | "audio" if has_chat => None,
        _ => kind(value),
    }
}

fn capabilities(item: &Value, has_chat: bool) -> Option<Category> {
    use Category::*;
    let mut result = None;
    for value in item["capabilities"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
    {
        match value {
            "TG" | "Multimodal-Omni" | "Realtime-Omni" | "Realtime-Chatting" => {
                return Some(Language);
            }
            "IG" => result = Some(Image),
            "VG" => result = Some(Video),
            "ASR"
            | "TTS"
            | "Realtime-Text-to-Speech"
            | "Realtime-ASR"
            | "Realtime-Audio-Translate" => result = Some(Audio),
            "TR" | "ME" | "3D-generation" => result = Some(Other),
            "VU" | "Reasoning" => {
                result.get_or_insert(Language);
            }
            _ => match hint_kind(value, has_chat) {
                Some(Language) => return Some(Language),
                Some(category) => result = Some(category),
                None => {}
            },
        }
    }
    result
}

fn by_name(id: &str) -> Option<Category> {
    use Category::*;
    let lower = id.rsplit('/').next()?.to_ascii_lowercase();
    let starts = |prefixes: &[&str]| prefixes.iter().any(|p| lower.starts_with(p));
    if starts(&[
        "text-embedding-",
        "embedding-",
        "rerank-",
        "omni-moderation-",
        "qwen3-embedding-",
        "qwen3-rerank-",
        "gemini-embedding-",
    ]) || matches!(lower.as_str(), "deepseek-search" | "deepseek-fetch")
    {
        Some(Other)
    } else if starts(&[
        "whisper-",
        "tts-",
        "asr-",
        "speech-",
        "cosyvoice",
        "doubao-seed-audio-",
        "kling-custom-voice",
        "qwen-tts",
        "qwen3-tts",
        "qwen3-asr",
        "qwen3-omni-flash-tts",
        "gpt-4o-mini-tts",
        "gpt-4o-transcribe",
        "gpt-4o-mini-transcribe",
    ]) {
        Some(Audio)
    } else if starts(&[
        "gpt-image-",
        "dall-e-",
        "imagen-",
        "qwen-image",
        "glm-image",
        "flux.1-",
        "stable-diffusion-",
        "wanx-v1",
        "wanx-sketch",
        "wanx-style",
        "gemini-nano-banana-",
        "doubao-seedream-",
        "minimax-h3-image",
        "topaz-bloom-",
        "topaz-high-fidelity-",
        "topaz-standard-",
        "topaz-wonder-",
    ]) || (lower.starts_with("gemini-") && lower.contains("-image"))
        || (lower.starts_with("wan") && (lower.contains("-t2i") || lower.contains("-i2i")))
    {
        Some(Image)
    } else if starts(&[
        "kling-",
        "magi-2",
        "happywan",
        "sora-",
        "veo-",
        "cogvideox-",
        "doubao-seedance-",
        "dreamina-seedance-",
        "topaz-rhea",
        "topaz-proteus",
    ]) || (lower.starts_with("wan")
        && ["-video", "-t2v", "-i2v", "-r2v"]
            .iter()
            .any(|s| lower.contains(s)))
    {
        Some(Video)
    } else if lower.starts_with("topaz-") {
        Some(Other)
    } else if starts(&[
        "gpt-",
        "chatgpt-",
        "claude-",
        "gemini-",
        "deepseek-",
        "glm-",
        "qwen-",
        "qwen2",
        "qwen3",
        "qwen4",
        "o1-",
        "o3-",
        "o4-",
    ]) {
        Some(Language)
    } else {
        None
    }
}

// Endpoint hints distinguish a chat-capable model from a dedicated tool only.
// They are never returned to the client as routing constraints.
pub(super) fn has_chat_endpoint(item: &Value) -> bool {
    item["supported_endpoint_types"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .any(|s| {
            matches!(
                s.trim().to_ascii_lowercase().as_str(),
                "openai"
                    | "openai-response"
                    | "openai-responses"
                    | "responses"
                    | "/responses"
                    | "/v1/responses"
                    | "openai-chat"
                    | "openai-chat-completions"
                    | "chat"
                    | "chat-completions"
                    | "/chat/completions"
                    | "/v1/chat/completions"
                    | "anthropic"
                    | "anthropic-messages"
                    | "claude"
                    | "messages"
                    | "/messages"
                    | "/v1/messages"
                    | "gemini"
                    | "gemini-generate-content"
                    | "generatecontent"
                    | "streamgeneratecontent"
            )
        })
}

pub(super) fn endpoint_tool_only(id: &str, has_chat: bool) -> bool {
    !has_chat || by_name(id).is_some_and(|kind| kind != Category::Language)
}

pub(super) fn classify(
    item: &Value,
    id: &str,
    has_chat: bool,
    specialized: bool,
) -> (Category, Evidence, bool) {
    use Category::*;
    use Evidence::*;

    if let Some(category) = item["type"].as_str().and_then(kind) {
        return (category, Declared, category != Language);
    }
    // Input modalities do not indicate purpose. Mixed outputs can still include text.
    if let Some(outputs) = item
        .get("output_modalities")
        .or_else(|| item["architecture"].get("output_modalities"))
        .and_then(Value::as_array)
    {
        let has = |name: &str| outputs.iter().any(|v| v == name);
        let category = if has("video") {
            Some(Video)
        } else if has("image") {
            Some(Image)
        } else if has("text") {
            Some(Language)
        } else {
            outputs.iter().filter_map(Value::as_str).find_map(kind)
        };
        if let Some(category) = category {
            return (category, Declared, !has("text") && category != Language);
        }
    }
    let chat_hint = has_chat
        || item["slug"].is_string()
        || (!specialized && item["supportedGenerationMethods"].is_array());
    if let Some(category) = capabilities(item, chat_hint) {
        return (category, Metadata, category != Language);
    }
    let tags = &item["tags"];
    let mut tagged = None;
    for category in tags
        .as_str()
        .into_iter()
        .chain(
            tags.as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str),
        )
        .flat_map(|s| s.split([',', '，']))
        .filter_map(|tag| hint_kind(tag, chat_hint))
    {
        if category == Language {
            return (Language, Metadata, false);
        }
        tagged.get_or_insert(category);
    }
    if let Some(category) = tagged {
        return (category, Metadata, true);
    }

    let endpoint = item["supported_endpoint_types"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .find_map(|s| match s.trim().to_ascii_lowercase().as_str() {
            "image"
            | "images"
            | "openai-image"
            | "image-generation"
            | "/v1/images/generations"
            | "/v1/images/edits" => Some(Image),
            "video" | "openai-video" | "video-generation" | "/v1/videos" => Some(Video),
            "audio" | "openai-audio" | "/v1/audio/speech" | "/v1/audio/transcriptions" => {
                Some(Audio)
            }
            "embeddings" | "/v1/embeddings" | "rerank" => Some(Other),
            "deepseek-tools-search" | "deepseek-tools-fetch" if !has_chat => Some(Other),
            _ => None,
        });
    if let Some(category) = endpoint {
        return (category, Endpoint, endpoint_tool_only(id, has_chat));
    }
    if let Some(category) = by_name(id)
        && (category != Language || !specialized)
    {
        return (category, Name, category != Language);
    }
    if specialized && !has_chat {
        (Other, Endpoint, true)
    } else if chat_hint {
        (Language, Protocol, false)
    } else {
        // Unidentified relay aliases remain selectable.
        (Other, Unknown, false)
    }
}
