use crate::skill_files::{MAX_SKILL_BYTES, MAX_SKILL_ENTRIES, plain_directory, skill_entries};
use std::collections::BTreeMap;
use std::fs::File;
use std::io::{Cursor, Read};
use std::path::Path;
use std::time::Duration;

pub(super) type Files = BTreeMap<String, Vec<u8>>;
const MANIFEST: &str = ".codex-plugin/plugin.json";

fn read_limited(reader: impl Read, remaining: &mut usize) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    reader
        .take(*remaining as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    *remaining = remaining
        .checked_sub(bytes.len())
        .ok_or("插件包不能超过 20 MiB")?;
    Ok(bytes)
}

fn check_path(path: &str) -> Result<(), String> {
    if path.len() > 400
        || path.split('/').count() > 18
        || path.split('/').any(|part| {
            let stem = part
                .split('.')
                .next()
                .unwrap_or_default()
                .trim()
                .to_ascii_uppercase();
            part.is_empty()
                || part.ends_with([' ', '.'])
                || part.contains([':', '\\', '"', '?', '*', '<', '>', '|'])
                || part.chars().any(char::is_control)
                || matches!(
                    stem.as_str(),
                    "NUL" | "AUX" | "PRN" | "CON" | "CONIN$" | "CONOUT$"
                )
                || (stem.starts_with("COM") || stem.starts_with("LPT"))
                    && stem.len() >= 4
                    && stem[3..].chars().count() == 1
        })
    {
        return Err("插件包包含不安全或过长的路径".into());
    }
    Ok(())
}

fn unzip(bytes: Vec<u8>) -> Result<Files, String> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| "无法打开 ZIP 文件")?;
    if archive.len() > MAX_SKILL_ENTRIES {
        return Err("压缩包条目超过 1000 项".into());
    }
    let mut remaining = MAX_SKILL_BYTES;
    let mut files = Files::new();
    for i in 0..archive.len() {
        let entry = archive
            .by_index(i)
            .map_err(|_| "不支持此压缩格式或加密 ZIP")?;
        let path = entry.name().trim_end_matches('/').to_owned();
        check_path(&path)?;
        if entry.is_symlink() || entry.enclosed_name().is_none() {
            return Err("压缩包不允许链接或目录外路径".into());
        }
        if entry.is_dir() {
            continue;
        }
        if entry.size() > remaining as u64 {
            return Err("插件展开后超过 20 MiB".into());
        }
        if files
            .insert(path, read_limited(entry, &mut remaining)?)
            .is_some()
        {
            return Err("ZIP 内有重复文件".into());
        }
    }
    let roots: Vec<_> = files
        .keys()
        .filter_map(|path| path.strip_suffix(MANIFEST))
        .filter(|root| root.is_empty() || root.ends_with('/'))
        .collect();
    let [root] = roots.as_slice() else {
        return Err("请选择仅包含一个 .codex-plugin/plugin.json 的包".into());
    };
    let prefix = root.to_string();
    Ok(files
        .into_iter()
        .filter_map(|(path, data)| Some((path.strip_prefix(&prefix)?.to_owned(), data)))
        .collect())
}

pub(super) fn local(path: &Path) -> Result<Files, String> {
    if path.is_dir() {
        plain_directory(path)?;
        if !path.join(MANIFEST).is_file() {
            return Err("目录中没有 .codex-plugin/plugin.json".into());
        }
        let mut remaining = MAX_SKILL_BYTES;
        let mut files = Files::new();
        for (relative, is_dir) in skill_entries(path)? {
            if is_dir || relative.starts_with(".git") {
                continue;
            }
            let name = relative
                .to_str()
                .ok_or("插件路径需要 UTF-8")?
                .replace('\\', "/");
            check_path(&name)?;
            let input = File::open(path.join(&relative)).map_err(|e| e.to_string())?;
            files.insert(name, read_limited(input, &mut remaining)?);
        }
        return Ok(files);
    }
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("zip"))
        || !crate::skill_files::plain_metadata(path)?.is_file()
    {
        return Err("请选择 ZIP 或插件目录".into());
    }
    let mut limit = MAX_SKILL_BYTES;
    unzip(read_limited(
        File::open(path).map_err(|e| e.to_string())?,
        &mut limit,
    )?)
}

fn github_zip(source: &str) -> Result<String, String> {
    let url = source
        .strip_prefix("https://github.com/")
        .ok_or("仅支持公开 GitHub 仓库链接")?;
    let mut segments = url.trim_end_matches('/').split('/');
    let owner = segments.next().unwrap_or_default();
    let repo = segments.next().unwrap_or_default().trim_end_matches(".git");
    if segments.next().is_some()
        || [owner, repo].iter().any(|part| {
            part.is_empty()
                || part.len() > 100
                || part.starts_with('.')
                || !part
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
        })
    {
        return Err("请提供 https://github.com/所有者/仓库 格式的公开仓库地址".into());
    }
    Ok(format!(
        "https://codeload.github.com/{owner}/{repo}/zip/HEAD"
    ))
}

pub(super) async fn read(source: String) -> Result<Files, String> {
    if !source.contains("://") {
        if !Path::new(&source).is_absolute() || source.starts_with(['\\', '/']) {
            return Err("请选择本机的绝对路径".into());
        }
        return tauri::async_runtime::spawn_blocking(move || local(Path::new(&source)))
            .await
            .map_err(|e| e.to_string())?;
    }
    let url = github_zip(&source)?;
    crate::channel_probe::install_crypto_provider();
    let mut response = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .user_agent("xizhou")
        .build()
        .map_err(|e| e.to_string())?
        .get(url)
        .send()
        .await
        .map_err(|_| "下载失败，请检查网络或改用本地 ZIP")?;
    if !response.status().is_success() {
        return Err(format!("下载失败：HTTP {}", response.status()));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "下载中断")? {
        if bytes.len() + chunk.len() > MAX_SKILL_BYTES {
            return Err("下载超过 20 MiB".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    tauri::async_runtime::spawn_blocking(move || unzip(bytes))
        .await
        .map_err(|e| e.to_string())?
}
