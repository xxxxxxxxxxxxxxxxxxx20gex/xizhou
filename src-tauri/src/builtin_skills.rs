use crate::skill_files::{backup_skill, plain_directory, plain_metadata, skill_entries};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use tauri::{AppHandle, Manager};

// Use the same file list for installed resources and the Debug source fallback.
type Entries = BTreeMap<PathBuf, bool>;
static BUILTINS: LazyLock<BTreeMap<String, Entries>> = LazyLock::new(|| {
    let config: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    let mut skills = BTreeMap::<String, Entries>::new();
    for path in config["bundle"]["resources"].as_array().unwrap() {
        if let Some((name, file)) = path.as_str().unwrap().strip_prefix("../bundled/skills/")
            .and_then(|path| path.split_once('/')) {
            let files = skills.entry(name.to_owned()).or_default();
            let path = Path::new(file);
            for dir in path.ancestors().skip(1).filter(|dir| !dir.as_os_str().is_empty()) {
                files.insert(dir.to_owned(), true);
            }
            files.insert(path.to_owned(), false);
        }
    }
    skills
});

pub(crate) fn reserved(name: &str) -> bool {
    BUILTINS.keys().any(|id| id.eq_ignore_ascii_case(name))
}

const BASELINE: &str = ".xizhou-builtin.sha256";

fn resolve_source(resource_root: &Path, skill_name: &str, development_root: Option<&Path>) -> Result<PathBuf, String> {
    // Tauri normally preserves parent resource paths under _up_. Debug/no-bundle
    // layouts may expose the same resource directly below resource_dir.
    let bundled_roots = [
        resource_root.join("_up_").join("bundled").join("skills"),
        resource_root.join("bundled").join("skills"),
    ];
    for root in bundled_roots {
        let candidate = root.join(skill_name);
        if candidate.join("SKILL.md").is_file() {
            return Ok(candidate);
        }
    }
    if let Some(root) = development_root {
        let candidate = root.join(skill_name);
        if candidate.join("SKILL.md").is_file() {
            return Ok(candidate);
        }
    }
    Err(format!("找不到内置 Skill：{skill_name}，请重新构建或安装应用"))
}

fn source(app: &AppHandle, skill_name: &str) -> Result<PathBuf, String> {
    let resource_root = app.path().resource_dir()
        .map_err(|error| format!("无法解析内置 Skill 资源目录：{error}"))?;
    #[cfg(debug_assertions)]
    let development_root = Some(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../bundled/skills"));
    #[cfg(not(debug_assertions))]
    let development_root: Option<PathBuf> = None;
    resolve_source(&resource_root, skill_name, development_root.as_deref())
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum Update {
    Current,
    Modified,
    Available { installed: String, bundled: String },
    Untracked { installed: String, bundled: String },
    Failed { error: String },
}

// Hash relative names and content separately so a rename or empty directory counts as a change.
fn snapshot(dir: &Path) -> Result<(String, Option<String>), String> {
    fingerprint(dir, skill_entries(dir)?)
}

fn fingerprint(dir: &Path, entries: impl IntoIterator<Item = (PathBuf, bool)>) -> Result<(String, Option<String>), String> {
    let mut hash = Sha256::new();
    let mut baseline = None;
    for (relative, directory) in entries {
        let path = dir.join(&relative);
        if relative == Path::new(BASELINE) {
            let value = fs::read_to_string(path).map_err(|e| format!("无法读取安装记录：{e}"))?;
            if value.len() != 64 || !value.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err("安装记录损坏，已保留本地副本".into());
            }
            baseline = Some(value);
            continue;
        }
        hash.update(relative.to_str().ok_or("技能文件名无效")?.replace('\\', "/"));
        hash.update([0, u8::from(directory)]);
        if !directory {
            hash.update(Sha256::digest(fs::read(path).map_err(|e| format!("读取技能文件失败：{e}"))?));
        }
    }
    Ok((format!("{:x}", hash.finalize()), baseline))
}

fn package_entries(source: &Path) -> Result<&'static Entries, String> {
    let name = source.file_name().and_then(|s| s.to_str()).ok_or("技能目录名称无效")?;
    let entries = BUILTINS.get(name).ok_or("未知的内置技能")?;
    plain_directory(source)?;
    for (path, directory) in entries {
        if plain_metadata(&source.join(path))?.is_dir() != *directory {
            return Err("内置技能资源格式无效".into());
        }
    }
    Ok(entries)
}

fn package_hash(source: &Path) -> Result<String, String> {
    Ok(fingerprint(source, package_entries(source)?.clone())?.0)
}

fn check(installed_dir: &Path, bundled: &str) -> Result<Update, String> {
    let (installed, baseline) = snapshot(installed_dir)?;
    let bundled = bundled.to_owned();
    Ok(if installed == bundled {
        Update::Current
    } else if let Some(original) = baseline {
        if original == installed { Update::Available { installed, bundled } } else { Update::Modified }
    } else {
        Update::Untracked { installed, bundled }
    })
}

fn stage(home: &Path, source: &Path) -> Result<(tempfile::TempDir, String), String> {
    let staging = tempfile::Builder::new().prefix(".skill-").tempdir_in(home).map_err(|e| e.to_string())?;
    let pending = staging.path().join("new");
    fs::create_dir(&pending).map_err(|e| e.to_string())?;
    for (file, directory) in package_entries(source)? {
        let target = pending.join(file);
        if *directory { fs::create_dir(target).map_err(|e| e.to_string())?; }
        else { fs::copy(source.join(file), target).map_err(|e| format!("复制技能文件失败：{e}"))?; }
    }
    let hash = snapshot(&pending)?.0;
    fs::write(pending.join(BASELINE), &hash).map_err(|e| format!("写入技能安装记录失败：{e}"))?;
    Ok((staging, hash))
}

#[tauri::command]
pub async fn prepare_builtin_skill(app: AppHandle, codex_home: PathBuf, name: String) -> Result<String, String> {
    if !BUILTINS.contains_key(&name) { return Err("未知的内置技能".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let home = checked_home(&app, &codex_home)?;
        let root = home.join("skills");
        fs::create_dir_all(&root).map_err(|error| format!("创建技能目录失败：{error}"))?;
        plain_directory(&root)?;
        let destination = root.join(&name);
        if destination.exists() { return Err("该目录已有技能，请刷新后再试".into()); }
        let (staging, _) = stage(&home, &source(&app, &name)?)?;
        fs::rename(staging.path().join("new"), &destination).map_err(|e| format!("准备内置技能失败：{e}"))?;
        Ok(destination.join("SKILL.md").to_string_lossy().into_owned())
    }).await.map_err(|e| e.to_string())?
}

fn checked_home(app: &AppHandle, expected: &Path) -> Result<PathBuf, String> {
    let home = crate::codex_home::resolve_codex_home(app)?;
    if !expected.is_absolute() || home != expected.canonicalize().map_err(|e| e.to_string())? {
        return Err("数据目录已切换，请重新打开技能页".into());
    }
    Ok(home)
}

#[tauri::command]
pub async fn builtin_skill_updates(app: AppHandle, codex_home: PathBuf) -> Result<BTreeMap<String, Update>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = checked_home(&app, &codex_home)?.join("skills");
        let mut updates = BTreeMap::new();
        if !root.try_exists().map_err(|e| e.to_string())? { return Ok(updates); }
        plain_directory(&root)?;
        for name in BUILTINS.keys() {
            let installed = root.join(name);
            if !installed.try_exists().map_err(|e| e.to_string())? { continue; }
            let status = source(&app, name).and_then(|dir| check(&installed, &package_hash(&dir)?))
                .unwrap_or_else(|error| Update::Failed { error });
            updates.insert(name.to_owned(), status);
        }
        Ok(updates)
    }).await.map_err(|e| e.to_string())?
}

fn replace(home: &Path, target: &Path, pending: &Path, bundled: &str, expected: &Update) -> Result<(), String> {
    if !matches!(expected, Update::Available {..} | Update::Untracked {..}) {
        return Err("该技能不可直接更新".into());
    }
    if check(target, bundled)? != *expected {
        return Err("技能内容已变化，请重新核对后更新".into());
    }
    let backup = backup_skill(home, target)?;
    // Recheck the directory actually moved, including its baseline, before publishing.
    let publish = || {
        if check(&backup, bundled)? != *expected {
            return Err("备份期间技能内容已变化".to_string());
        }
        fs::rename(pending, target).map_err(|e| format!("切换技能版本失败：{e}"))
    };
    if let Err(error) = publish() {
        return match fs::rename(&backup, target) {
            Ok(()) => Err(format!("{error}，已恢复原版本")),
            Err(restore) => Err(format!("{error}，自动恢复失败：{restore}。原版本保存在 {}", backup.display())),
        };
    }
    Ok(())
}

fn refresh_tracked(home: &Path, installed: &Path, source: &Path) -> Result<(), String> {
    let hash = package_hash(source)?;
    let baseline = installed.join(BASELINE);
    if !plain_metadata(&baseline)?.is_file() { return Err("技能安装记录无效".into()); }
    let previous = fs::read_to_string(baseline).map_err(|e| e.to_string())?;
    if previous == hash { return Ok(()); }
    let expected = check(installed, &hash)?;
    if matches!(expected, Update::Available { .. }) {
        let (staging, staged) = stage(home, source)?;
        replace(home, installed, &staging.path().join("new"), &staged, &expected)?;
    }
    Ok(())
}

// Update before Core indexes skills. A broken optional skill must not block other tasks.
pub fn refresh_builtins(app: &AppHandle, home: &Path) {
    let root = home.join("skills");
    if !root.exists() || plain_directory(&root).is_err() { return; }
    for name in BUILTINS.keys() {
        let installed = root.join(name);
        if !installed.join(BASELINE).exists() { continue; }
        let result = plain_directory(&installed).and_then(|()| refresh_tracked(home, &installed, &source(app, name)?));
        if let Err(error) = result { eprintln!("内置技能 {name} 更新失败：{error}"); }
    }
}

#[tauri::command]
pub async fn update_builtin_skill(app: AppHandle, codex_home: PathBuf, name: String, expected: Update) -> Result<(), String> {
    if !BUILTINS.contains_key(&name) { return Err("仅可更新栖舟随包技能".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let home = checked_home(&app, &codex_home)?;
        plain_directory(&home.join("skills"))?;
        let (staging, hash) = stage(&home, &source(&app, &name)?)?;
        replace(&home, &home.join("skills").join(name), &staging.path().join("new"), &hash, &expected)
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(tracked: bool) -> (tempfile::TempDir, PathBuf, PathBuf) {
        let root = tempfile::tempdir().unwrap();
        let source = root.path().join("cs-docs");
        let installed = root.path().join("skills/amap");
        fs::create_dir_all(installed.join("scripts")).unwrap();
        fs::write(installed.join("SKILL.md"), "old").unwrap();
        fs::write(installed.join("scripts/old.py"), "old").unwrap();
        if tracked {
            fs::write(installed.join(BASELINE), snapshot(&installed).unwrap().0).unwrap();
        }
        fs::create_dir_all(source.join("agents")).unwrap();
        fs::write(source.join("agents/openai.yaml"), "test").unwrap();
        fs::write(source.join("SKILL.md"), "new").unwrap();
        (root, source, installed)
    }

    #[test]
    fn tracked_and_confirmed_legacy_updates_preserve_the_entire_old_tree() {
        for tracked in [true, false] {
            let (root, source, installed) = fixture(tracked);
            let home = root.path();
            let (staging, hash) = stage(home, &source).unwrap();
            let expected = check(&installed, &hash).unwrap();
            let json = serde_json::to_value(&expected).unwrap();
            assert_eq!(json["state"], if tracked { "available" } else { "untracked" });
            replace(home, &installed, &staging.path().join("new"), &hash, &expected).unwrap();
            assert_eq!(snapshot(&installed).unwrap(), (hash.clone(), Some(hash)));
            assert!(!installed.join("scripts").exists());
            let backup = fs::read_dir(home.join("uninstalled-skills")).unwrap().next().unwrap().unwrap().path();
            assert_eq!(fs::read_to_string(backup.join("scripts/old.py")).unwrap(), "old");
            assert_eq!(backup.join(BASELINE).exists(), tracked);
        }
    }

    #[test]
    fn changed_files_or_package_invalidate_the_update_before_backup() {
        let (root, source, installed) = fixture(true);
        let home = root.path();
        let (staging, hash) = stage(home, &source).unwrap();
        let pending = staging.path().join("new");
        let expected = check(&installed, &hash).unwrap();
        assert!(replace(home, &installed, &pending, "different", &expected).is_err());
        fs::write(installed.join("scripts/old.py"), "user").unwrap();
        assert_eq!(check(&installed, &hash).unwrap(), Update::Modified);
        for status in [expected, Update::Modified] {
            assert!(replace(home, &installed, &pending, &hash, &status).is_err());
        }
        assert_eq!(fs::read_to_string(installed.join("scripts/old.py")).unwrap(), "user");
        assert!(!home.join("uninstalled-skills").exists());
    }

    #[test]
    fn unknown_copy_cannot_be_silently_promoted_and_bad_markers_fail_closed() {
        let (root, source, installed) = fixture(false);
        let (staging, hash) = stage(root.path(), &source).unwrap();
        let forged = Update::Available { installed: snapshot(&installed).unwrap().0, bundled: hash.clone() };
        assert!(replace(root.path(), &installed, &staging.path().join("new"), &hash, &forged).is_err());
        fs::write(installed.join(BASELINE), "broken").unwrap();
        assert!(check(&installed, &hash).is_err());
        assert!(!root.path().join("uninstalled-skills").exists());
    }

    #[test]
    fn additions_deletions_and_oversize_trees_are_not_update_candidates() {
        let (_root, source, installed) = fixture(true);
        let hash = package_hash(&source).unwrap();
        fs::create_dir(installed.join("notes")).unwrap();
        assert_eq!(check(&installed, &hash).unwrap(), Update::Modified);
        fs::remove_dir(installed.join("notes")).unwrap();
        fs::remove_file(installed.join("scripts/old.py")).unwrap();
        assert_eq!(check(&installed, &hash).unwrap(), Update::Modified);
        fs::File::create(installed.join("large")).unwrap().set_len(21 * 1024 * 1024).unwrap();
        assert!(check(&installed, &hash).unwrap_err().contains("20 MiB"));
    }

    #[test]
    fn backup_and_publish_errors_leave_original_at_same_path() {
        for block_backup in [true, false] {
            let (root, source, installed) = fixture(true);
            let home = root.path();
            if block_backup { fs::write(home.join("uninstalled-skills"), "blocked").unwrap(); }
            let hash = package_hash(&source).unwrap();
            let expected = check(&installed, &hash).unwrap();
            let error = replace(home, &installed, &home.join("missing"), &hash, &expected).unwrap_err();
            if !block_backup { assert!(error.contains("已恢复原版本")); }
            assert_eq!(check(&installed, &hash).unwrap(), expected);
        }
    }

    #[test]
    fn packaged_skills_use_only_the_manifest_and_preserve_local_edits() {
        let root = tempfile::tempdir().unwrap();
        assert_eq!(BUILTINS.len(), 6);
        for name in BUILTINS.keys() {
            let packaged = root.path().join("_up_/bundled/skills").join(name);
            let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("../bundled/skills").join(name);
            fs::create_dir_all(&packaged).unwrap();
            for (path, directory) in package_entries(&src).unwrap() {
                if *directory { fs::create_dir(packaged.join(path)).unwrap(); }
                else { fs::copy(src.join(path), packaged.join(path)).unwrap(); }
            }
            let source = resolve_source(root.path(), name, None).unwrap();
            let expected = package_hash(&source).unwrap();
            fs::write(source.join(".env.local"), "private fixture").unwrap();
            let (staged, hash) = stage(root.path(), &source).unwrap();
            let installed = staged.path().join("new");
            assert_eq!(hash, expected);
            assert_eq!(check(&installed, &hash).unwrap(), Update::Current);
            assert!(!installed.join(".env.local").exists());
        }
    }

    #[test]
    fn startup_refresh_only_replaces_untouched_tracked_copies() {
        let (root, source, installed) = fixture(true);
        refresh_tracked(root.path(), &installed, &source).unwrap();
        assert_eq!(check(&installed, &package_hash(&source).unwrap()).unwrap(), Update::Current);
        fs::write(installed.join("SKILL.md"), "local").unwrap();
        fs::write(source.join("SKILL.md"), "next").unwrap();
        refresh_tracked(root.path(), &installed, &source).unwrap();
        assert_eq!(fs::read_to_string(installed.join("SKILL.md")).unwrap(), "local");
        assert_eq!(fs::read_dir(root.path().join("uninstalled-skills")).unwrap().count(), 1);
    }

    #[test]
    fn development_fallback_is_explicit_and_packaged_source_wins() {
        let root = tempfile::tempdir().unwrap();
        let dev = root.path().join("development");
        fs::create_dir_all(dev.join("amap")).unwrap();
        fs::write(dev.join("amap/SKILL.md"), "development").unwrap();
        assert!(resolve_source(root.path(), "amap", None).is_err());
        assert_eq!(resolve_source(root.path(), "amap", Some(&dev)).unwrap(), dev.join("amap"));
        let packaged = root.path().join("_up_/bundled/skills/amap");
        fs::create_dir_all(&packaged).unwrap();
        fs::write(packaged.join("SKILL.md"), "packaged").unwrap();
        assert_eq!(resolve_source(root.path(), "amap", Some(&dev)).unwrap(), packaged);
    }

    #[test]
    fn direct_resource_layout_is_supported_without_exposing_a_path_on_failure() {
        let root = tempfile::tempdir().unwrap();
        let direct = root.path().join("bundled/skills/cs-docs");
        fs::create_dir_all(&direct).unwrap();
        fs::write(direct.join("SKILL.md"), "direct resource").unwrap();
        assert_eq!(resolve_source(root.path(), "cs-docs", None).unwrap(), direct);
        let error = resolve_source(root.path(), "missing", None).unwrap_err();
        assert_eq!(error, "找不到内置 Skill：missing，请重新构建或安装应用");
        assert!(!error.contains(root.path().to_string_lossy().as_ref()));
    }
}
