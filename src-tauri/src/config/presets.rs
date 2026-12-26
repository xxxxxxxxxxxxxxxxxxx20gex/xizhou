use super::{
    Channel, ChannelCatalog, ChannelConversationSettings, ModelSettings, SETTINGS_SCHEMA_VERSION,
    VENDOR_OPENAI, VENDOR_YUNYI,
};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

/// 首次配置只预填渠道，模型由用户按自己的密钥选择。
pub fn default_settings() -> ModelSettings {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let id = format!("{VENDOR_YUNYI}-{nanos:x}");
    let channel = Channel {
        id: id.clone(),
        vendor: VENDOR_YUNYI.to_string(),
        name: "云驿".to_string(),
        base_url: "https://gateway.doublell.online/v1".to_string(),
        catalog: ChannelCatalog::VendorDefault,
        conversation: ChannelConversationSettings::default(),
    };
    ModelSettings {
        schema_version: SETTINGS_SCHEMA_VERSION,
        active_channel_id: Some(id),
        routed: false,
        channels: vec![channel],
    }
}

// 仅在启动加载时检查旧版初始项。正常读配置和发送对话不需要额外访问凭据管理器。
pub(super) fn load_initial(
    path: &Path,
    has_key: impl FnOnce(&str) -> Result<bool, String>,
) -> Result<ModelSettings, String> {
    let settings = super::read_settings_file(path)?;
    let [channel] = settings.channels.as_slice() else {
        return Ok(settings);
    };
    if settings.routed
        || channel.vendor != VENDOR_OPENAI
        || channel.name != "OpenAI 官方"
        || channel.base_url != "https://api.openai.com/v1"
        || channel.catalog != ChannelCatalog::VendorDefault
    {
        return Ok(settings);
    }
    let legacy_defaults = ChannelConversationSettings {
        model_id: Some("gpt-5.6-sol".into()),
        ..Default::default()
    };
    // 凭据状态另由 channel_secret_presence 报告。无法确认时保持原渠道可见。
    if channel.conversation != legacy_defaults || !matches!(has_key(&channel.id), Ok(false)) {
        return Ok(settings);
    }
    let initial = default_settings();
    super::write_settings_file(path, &initial)?;
    Ok(initial)
}
