mod source;
#[cfg(test)]
mod tests;

use crate::codex_home::{display, lock_storage, resolve_codex_home};
use crate::skill_files::{MAX_SKILL_ENTRIES, plain_directory};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Manager};
use tempfile::TempDir;

const INDEX: &str = ".agents/plugins/marketplace.json";
const METADATA: &str = "receipt.json";
const MANIFEST: &str = ".codex-plugin/plugin.json";

#[derive(Default)]
pub struct Staging(Mutex<Option<Pending>>);

struct Pending {
    dir: TempDir,
    package: Package,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Package {
    name: String,
    version: String,
    digest: String,
    source: String,
    skills: Vec<String>,
    resources: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Prepared {
    package: Package,
    marketplace_path: String,
}

fn valid_name(name: &str) -> bool {
    (1..=64).contains(&name.len())
        && name.as_bytes()[0].is_ascii_alphanumeric()
        && name
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"-_".contains(&c))
}

fn inspect(files: &source::Files, origin: String) -> Result<Package, String> {
    let manifest: Value = serde_json::from_slice(files.get(MANIFEST).ok_or("缺少插件清单")?)
        .map_err(|_| "插件清单不是有效 JSON")?;
    let name = manifest["name"]
        .as_str()
        .filter(|n| valid_name(n))
        .ok_or("插件名仅支持小写字母、数字、短横线和下划线")?;
    let version = manifest["version"]
        .as_str()
        .filter(|v| {
            !v.is_empty()
                && v.len() <= 64
                && v.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b".+-".contains(&b))
        })
        .ok_or("需要有效的插件版本号")?;
    if manifest.as_object().ok_or("无效的清单")?.keys().any(|k| {
        !matches!(
            k.as_str(),
            "name"
                | "version"
                | "description"
                | "author"
                | "license"
                | "keywords"
                | "homepage"
                | "repository"
                | "interface"
                | "skills"
        )
    }) || !matches!(
        manifest["skills"].as_str(),
        Some("skills" | "./skills" | "./skills/" | "skills/")
    ) {
        return Err("当前只能安装 skills/ 纯技能包；不接入 MCP、钩子、应用或其他扩展权限".into());
    }
    let mut seen = HashSet::new();
    let mut directories = HashSet::new();
    let mut file_count = 0;
    let mut skills = Vec::new();
    let mut digest = Sha256::new();
    for (path, data) in files {
        if !seen.insert(path.to_lowercase()) {
            return Err("插件包含大小写重名文件".into());
        }
        let lower = path.to_ascii_lowercase();
        if matches!(lower.as_str(), ".mcp.json" | "mcp.json")
            || lower.starts_with("hooks/")
            || lower.ends_with("/.mcp.json")
            || lower.ends_with("/hooks.json")
            || lower.ends_with("/agents/openai.yaml")
            || lower.ends_with("/skill.json")
        {
            return Err("插件含独立工具、钩子或未验证的技能配置，未安装".into());
        }
        if path != MANIFEST && !path.starts_with("skills/") {
            continue;
        }
        // ZIP files can omit directory records; count the paths we will actually create.
        directories.extend(path.match_indices('/').map(|(i, _)| &path[..i]));
        file_count += 1;
        if file_count + directories.len() > MAX_SKILL_ENTRIES {
            return Err("技能包展开后超过 1000 个文件或目录".into());
        }
        if let Some(skill) = path
            .strip_prefix("skills/")
            .and_then(|p| p.strip_suffix("/SKILL.md"))
        {
            if !valid_name(skill)
                || data.len() > 256 * 1024
                || !data.starts_with(b"---")
                || std::str::from_utf8(data).is_err()
            {
                return Err("技能目录名或 SKILL.md 格式无效".into());
            }
            skills.push(skill.to_string());
        }
        digest.update((path.len() as u64).to_le_bytes());
        digest.update(path.as_bytes());
        digest.update((data.len() as u64).to_le_bytes());
        digest.update(data);
    }
    if skills.is_empty() || skills.len() > 100 {
        return Err("每包必须含 1–100 个技能".into());
    }
    let resources = file_count - 1 - skills.len();
    Ok(Package {
        name: name.into(),
        version: version.into(),
        digest: format!("{:x}", digest.finalize()),
        source: origin,
        skills,
        resources,
    })
}

fn index(name: &str) -> Value {
    json!({ "name":"xizhou-local", "plugins":[{ "name":name,"source":{"source":"local","path":"./plugins/package"},
        "policy":{"installation":"AVAILABLE","authentication":"ON_INSTALL"},"category":"Productivity" }] })
}

fn stage(root: &Path, files: source::Files, origin: String) -> Result<Pending, String> {
    let package = inspect(&files, origin)?;
    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    plain_directory(root)?;
    let dir = tempfile::Builder::new()
        .prefix(".stage-")
        .tempdir_in(root)
        .map_err(|e| e.to_string())?;
    let write = |relative: &str, data: &[u8]| -> Result<(), String> {
        let target = dir.path().join(relative);
        fs::create_dir_all(target.parent().ok_or("无效路径")?).map_err(|e| e.to_string())?;
        fs::write(target, data).map_err(|e| e.to_string())
    };
    for (path, data) in files {
        if path == MANIFEST || path.starts_with("skills/") {
            write(&format!("plugins/package/{path}"), &data)?;
        }
    }
    write(INDEX, index(&package.name).to_string().as_bytes())?;
    write(
        METADATA,
        &serde_json::to_vec(&package).map_err(|e| e.to_string())?,
    )?;
    Ok(Pending { dir, package })
}

fn receipt(path: &Path) -> Result<Package, String> {
    plain_directory(path)?;
    let file = path.join(METADATA);
    if crate::skill_files::plain_metadata(&file)?.len() > 65536 {
        return Err("插件记录过大".into());
    }
    let record: Package = serde_json::from_slice(&fs::read(file).map_err(|e| e.to_string())?)
        .map_err(|_| "无法读取插件记录")?;
    if !valid_name(&record.name)
        || record.digest.len() != 64
        || record.skills.len() > 100
        || record.resources > MAX_SKILL_ENTRIES
    {
        return Err("无效的插件记录".into());
    }
    Ok(record)
}

fn verify(dir: &Path, expected: &Package) -> Result<(), String> {
    // Check the fixed wrapper separately: its index and receipt are not part of the user's quota.
    let changed = "本地插件文件已变化，操作已停止";
    for (relative, allowed) in [
        ("", &[".agents", "plugins", METADATA][..]),
        (".agents", &["plugins"]),
        (".agents/plugins", &["marketplace.json"]),
        ("plugins", &["package"]),
        ("plugins/package", &[".codex-plugin", "skills"]),
    ] {
        let path = dir.join(relative);
        plain_directory(&path)?;
        for entry in fs::read_dir(path).map_err(|e| e.to_string())? {
            let name = entry.map_err(|e| e.to_string())?.file_name();
            if !allowed.iter().any(|part| name == *part) {
                return Err(changed.into());
            }
        }
    }
    let index_path = dir.join(INDEX);
    let index_data = index(&expected.name).to_string();
    if crate::skill_files::plain_metadata(&index_path)?.len() != index_data.len() as u64
        || fs::read(index_path).map_err(|e| e.to_string())? != index_data.as_bytes()
        || receipt(dir)? != *expected
    {
        return Err(changed.into());
    }
    let files = source::local(&dir.join("plugins/package"))?;
    if files.len() != expected.resources + expected.skills.len() + 1
        || inspect(&files, expected.source.clone())? != *expected
    {
        return Err(changed.into());
    }
    Ok(())
}

pub(crate) fn installed(home: &Path) -> Result<Vec<Package>, String> {
    let root = home.join("xizhou-plugins");
    if !root.try_exists().map_err(|e| e.to_string())? {
        return Ok(vec![]);
    }
    plain_directory(&root)?;
    let mut packages = Vec::new();
    for entry in fs::read_dir(root).map_err(|e| e.to_string())? {
        let path = entry.map_err(|e| e.to_string())?.path();
        let Some(name) = path
            .file_name()
            .and_then(|p| p.to_str())
            .filter(|n| valid_name(n))
        else {
            continue;
        };
        if packages.len() >= 200 {
            return Err("个人插件超过 200 项".into());
        }
        let item = receipt(&path)?;
        if item.name != name {
            return Err("插件目录与安装记录不匹配".into());
        }
        packages.push(item);
    }
    packages.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(packages)
}

fn root(app: &AppHandle, home: &str) -> Result<PathBuf, String> {
    let current = resolve_codex_home(app)?;
    if !display(&current)
        .replace('/', "\\")
        .eq_ignore_ascii_case(&home.trim_start_matches(r"\\?\").replace('/', "\\"))
    {
        return Err("数据目录已改变，请重新打开插件页".into());
    }
    Ok(current.join("xizhou-plugins"))
}

#[tauri::command]
pub async fn prepare_plugin_package(
    app: AppHandle,
    home: String,
    source: String,
) -> Result<Prepared, String> {
    if source.len() > 2048 || source.chars().any(char::is_control) {
        return Err("插件来源无效".into());
    }
    let files = source::read(source.clone()).await?;
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = lock_storage(&app)?;
        let staged = stage(&root(&app, &home)?, files, source)?;
        let prepared = Prepared {
            marketplace_path: display(&staged.dir.path().join(INDEX)),
            package: staged.package.clone(),
        };
        let state = app.state::<Staging>();
        *state.0.lock().map_err(|_| "插件预览状态异常")? = Some(staged);
        Ok(prepared)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn discard_plugin_package(app: AppHandle, marketplace_path: String) -> Result<(), String> {
    let state = app.state::<Staging>();
    let mut pending = state.0.lock().map_err(|_| "插件预览状态异常")?;
    if pending
        .as_ref()
        .is_some_and(|p| display(&p.dir.path().join(INDEX)) == marketplace_path)
    {
        *pending = None;
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    name: String,
    previous: Option<String>,
    candidate: Option<String>,
    marketplace_path: Option<String>,
}

fn change(
    root: &Path,
    pending: &mut Option<Pending>,
    change: Change,
    commit: bool,
) -> Result<Option<String>, String> {
    if !valid_name(&change.name) || (change.previous.is_none() && change.candidate.is_none()) {
        return Err("无效的插件变更".into());
    }
    plain_directory(root)?;
    let destination = root.join(&change.name);
    let existing = if let Some(digest) = change.previous {
        let old = receipt(&destination)?;
        if old.name != change.name || old.digest != digest {
            return Err("插件已更新，请重新检查".into());
        }
        verify(&destination, &old)?;
        Some(display(&destination.join(INDEX)))
    } else {
        if destination.try_exists().map_err(|e| e.to_string())? {
            return Err("已有同名插件，未覆盖".into());
        }
        if installed(root.parent().ok_or("无效的插件目录")?)?.len() >= 200 {
            return Err("个人插件已达 200 项上限".into());
        }
        None
    };
    if let Some(digest) = &change.candidate {
        let item = pending.as_ref().ok_or("预览已失效，请重新检查")?;
        if item.dir.path().parent() != Some(root)
            || item.package.digest != *digest
            || item.package.name != change.name
            || Some(display(&item.dir.path().join(INDEX))) != change.marketplace_path
        {
            return Err("待安装插件发生变化，请重新检查".into());
        }
        verify(item.dir.path(), &item.package)?;
    }
    if !commit {
        return Ok(existing);
    }
    let backup = tempfile::Builder::new()
        .prefix(".replaced-")
        .tempdir_in(root)
        .map_err(|e| e.to_string())?;
    let previous = backup.path().join("old");
    if existing.is_some() {
        fs::rename(&destination, &previous).map_err(|e| e.to_string())?;
    }
    if change.candidate.is_some() {
        let item = pending.take().ok_or("预览已过期")?;
        if let Err(e) = fs::rename(item.dir.path(), &destination) {
            if existing.is_some() && fs::rename(&previous, &destination).is_err() {
                return Err(format!(
                    "安装失败，原副本保留在 {}",
                    display(&backup.keep())
                ));
            }
            return Err(format!("无法替换插件：{e}"));
        }
    }
    Ok(None)
}

#[tauri::command]
pub async fn check_plugin_change(
    app: AppHandle,
    home: String,
    request: Change,
    commit: bool,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _lock = lock_storage(&app)?;
        let state = app.state::<Staging>();
        let mut pending = state.0.lock().map_err(|_| "插件预览状态异常")?;
        change(&root(&app, &home)?, &mut pending, request, commit)
    })
    .await
    .map_err(|e| e.to_string())?
}
