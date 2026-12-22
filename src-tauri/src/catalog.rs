use std::fs;
use std::path::{Path, PathBuf};

use crate::config::{Channel, VENDOR_DEEPSEEK};
use serde_json::Value;

/// DeepSeek 官方 Codex 模型目录，随应用编译进二进制。
///
/// 来源：https://cdn.deepseek.com/api-docs/codex-deepseek-setup-en.ps1（`$ModelsJson`），
/// 获取日期 2026-09-10。Codex 只接受 `model_catalog_json` 指向的文件，因此启动时
/// 将目录写入栖舟的数据目录，避免依赖安装包资源路径。
const DEEPSEEK_CATALOG: &str = include_str!("../../assets/catalogs/deepseek-models.json");

/// 返回该厂商需要注入的模型目录路径；使用 Core 内置目录的厂商返回 `None`。
pub fn materialize_catalog(codex_home: &Path, vendor: &str) -> Result<Option<PathBuf>, String> {
    if vendor != VENDOR_DEEPSEEK {
        return Ok(None);
    }
    write_catalog(codex_home, "deepseek-models.json", DEEPSEEK_CATALOG).map(Some)
}

// model_catalog_json replaces (rather than extends) the bundled metadata. Only
// combine catalogs when DeepSeek and another vendor share the same process.
pub fn combined_catalog(
    home: &Path,
    executable: &Path,
    channels: &[Channel],
) -> Result<Option<PathBuf>, String> {
    if !channels.iter().any(|c| c.vendor == VENDOR_DEEPSEEK) {
        return Ok(None);
    }
    if channels.iter().all(|c| c.vendor == VENDOR_DEEPSEEK) {
        return materialize_catalog(home, VENDOR_DEEPSEEK);
    }
    let mut command = std::process::Command::new(executable);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let result = command
        .args(["debug", "models", "--bundled"])
        .env("CODEX_HOME", home)
        .output()
        .map_err(|_| "无法读取内核自带的模型目录。")?;
    if !result.status.success() {
        return Err("当前内核不支持读取自带目录，请检查运行环境。".into());
    }
    let merged = merge(&result.stdout).ok_or("内核模型目录格式不兼容。")?;
    write_catalog(home, "combined-models.json", &merged).map(Some)
}

fn merge(data: &[u8]) -> Option<String> {
    let mut core: Value = serde_json::from_slice(data).ok()?;
    let native = core.get_mut("models")?.as_array_mut()?;
    let deepseek: Value = serde_json::from_str(DEEPSEEK_CATALOG).ok()?;
    for item in deepseek["models"].as_array()? {
        if !native.iter().any(|m| m["slug"] == item["slug"]) {
            native.push(item.clone())
        }
    }
    serde_json::to_string(&core).ok()
}

fn write_catalog(codex_home: &Path, name: &str, contents: &str) -> Result<PathBuf, String> {
    let directory = codex_home.join("codex-shell");
    fs::create_dir_all(&directory)
        .map_err(|error| format!("创建模型目录失败（{}）：{error}", directory.display()))?;
    let path = directory.join(name);
    let current = fs::read_to_string(&path).ok();
    if current.as_deref() != Some(contents) {
        fs::write(&path, contents)
            .map_err(|error| format!("写入模型目录失败（{}）：{error}", path.display()))?;
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn merge_preserves_native_metadata_and_unique_slugs() {
        let merged=merge(br#"{"models":[{"slug":"gpt-fixture","priority":1},{"slug":"deepseek-flash","priority":9}]}"#).unwrap();
        let data: Value = serde_json::from_str(&merged).unwrap();
        let models = data["models"].as_array().unwrap();
        assert_eq!(models.len(), 3);
        assert_eq!(models[0]["slug"], "gpt-fixture");
        assert_eq!(models[1]["priority"], 9);
        assert_eq!(models[2]["slug"], "deepseek-v4-pro");
        assert!(merge(b"{}").is_none());
    }
}
