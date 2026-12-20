use super::{source::Files, valid_name};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

pub(super) const CONFIG: &str = ".mcp.json";
pub(super) const LIMIT: usize = 8;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Config {
    mcp_servers: BTreeMap<String, Launch>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Launch {
    command: String,
    #[serde(default)]
    args: Vec<String>,
}

fn literal(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= 1024
        && text.trim() == text
        && text
            .chars()
            .all(|c| c.is_alphanumeric() || "-_./\\:@+ ".contains(c))
        && !text.contains("://")
        && !text.starts_with(['\\', '/'])
        && !matches!(
            text.trim_start_matches('-').to_ascii_lowercase().as_str(),
            "token" | "password" | "secret" | "api-key" | "api_key" | "apikey" | "authorization"
        )
}

pub(super) fn inspect(manifest: &Value, files: &Files) -> Result<BTreeMap<String, Launch>, String> {
    match (manifest.get("mcpServers"), files.get(CONFIG)) {
        (None, None) => Ok(BTreeMap::new()),
        (Some(path), Some(data)) if matches!(path.as_str(), Some("./.mcp.json" | ".mcp.json")) => {
            if data.len() > 16 * 1024 {
                return Err("MCP 声明不能超过 16 KiB".into());
            }
            let config: Config = serde_json::from_slice(data).map_err(
                |_| "仅支持 .mcp.json 中的 stdio 命令和参数，其他服务请在 MCP 中单独配置",
            )?;
            let servers = config.mcp_servers;
            if servers.is_empty() || servers.len() > LIMIT {
                return Err("每个插件支持 1–8 个 MCP 服务".into());
            }
            for (name, launch) in &servers {
                if !valid_name(name)
                    || !literal(&launch.command)
                    || launch.args.len() > 32
                    || !launch.args.iter().all(|arg| literal(arg))
                {
                    return Err(
                        "请使用简单服务名、命令和不含凭据或变量的普通参数；复杂配置请单独添加 MCP"
                            .into(),
                    );
                }
            }
            Ok(servers)
        }
        _ => Err("插件须用 mcpServers 声明根目录下的 .mcp.json".into()),
    }
}
