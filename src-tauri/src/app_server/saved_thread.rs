use super::{AppServerState, State};
use crate::codex_home::display;
use rusqlite::{Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    fs::File,
    io,
    path::{Component, Path, PathBuf},
    time::Duration,
};

mod forks;
mod usage;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedThreadSummary {
    permission: Option<SavedPermission>,
    token_usage: Option<usage::TokenUsage>,
}

// A label for the last persisted sandbox, never a profile to send to Core.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SavedPermission {
    Full,
    Workspace,
    Read,
    Custom,
}

fn folder_key(path: &str) -> String {
    display(Path::new(path))
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_lowercase()
}

fn scope(policy: &Value, cwd: &str, folders: &[String]) -> Option<SavedPermission> {
    use SavedPermission::*;
    match policy["type"].as_str()? {
        "disabled" | "danger-full-access" => return Some(Full),
        "read-only" if policy["network_access"].is_null() || policy["network_access"] == false => {
            return Some(Read);
        }
        "workspace-write"
            if (policy["network_access"].is_null() || policy["network_access"] == false)
                && (policy["writable_roots"].is_null()
                    || policy["writable_roots"]
                        .as_array()
                        .is_some_and(Vec::is_empty)) =>
        {
            return Some(Workspace);
        }
        "read-only" | "workspace-write" | "external" | "external-sandbox" => return Some(Custom),
        "managed" => (),
        _ => return None,
    }
    let fs = &policy["file_system"];
    if policy["network"] != "restricted" || fs["type"] != "restricted" {
        return Some(Custom);
    }
    let mut read_root = false;
    let mut writes = HashSet::new();
    let mut write_temp = false;
    for entry in fs["entries"].as_array()? {
        let path = &entry["path"];
        match (entry["access"].as_str()?, path["type"].as_str()?) {
            ("read", "special") if path["value"]["kind"] == "root" => read_root = true,
            ("read", "path") => (),
            ("write", "path") => {
                writes.insert(folder_key(path["path"].as_str()?));
            }
            ("write", "special")
                if matches!(path["value"]["kind"].as_str(), Some("tmpdir" | "slash_tmp")) =>
            {
                write_temp = true
            }
            _ => return Some(Custom),
        }
    }
    if read_root && writes.is_empty() && !write_temp {
        return Some(Read);
    }
    // Core persists one managed write per source. Extra grants remain custom.
    let workspace = writes.contains(&folder_key(cwd))
        && (writes.len() == 1 || writes == folders.iter().map(|path| folder_key(path)).collect());
    Some(if read_root && workspace {
        Workspace
    } else {
        Custom
    })
}

fn open_rollout(home: &Path, id: &str, path: &Path) -> io::Result<Option<File>> {
    let home = display(home);
    let path = display(path);
    let Ok(relative) = Path::new(&path).strip_prefix(&home) else {
        return Ok(None);
    };
    if !(relative.starts_with("sessions") || relative.starts_with("archived_sessions"))
        || relative
            .components()
            .any(|part| !matches!(part, Component::Normal(_)))
    {
        return Ok(None);
    }
    let home = Path::new(&home).canonicalize()?;
    let file = home.join(relative).canonicalize()?;
    let name = file
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or_default();
    // A reverted thread may have a new revision suffix after the thread ID.
    if !(file.starts_with(home.join("sessions"))
        || file.starts_with(home.join("archived_sessions")))
        || !name.starts_with("rollout-")
        || !name.ends_with(".jsonl")
        || !(name.ends_with(&format!("-{id}.jsonl")) || name.contains(&format!("-{id}_")))
    {
        return Ok(None);
    }
    File::open(file).map(Some)
}

fn open_index(home: &Path) -> rusqlite::Result<Connection> {
    let db = Connection::open_with_flags(
        home.join("state_5.sqlite"),
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;
    db.busy_timeout(Duration::ZERO)?;
    db.pragma_update(None, "trusted_schema", false)?;
    Ok(db)
}

fn read_index(
    home: &Path,
    id: &str,
    folders: &[String],
) -> rusqlite::Result<Option<SavedThreadSummary>> {
    let db = open_index(home)?;
    let row = db
        .query_row(
            "SELECT sandbox_policy, cwd, rollout_path FROM threads WHERE id = ?1",
            [id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            },
        )
        .optional()?;
    Ok(row.map(|(policy, cwd, path)| SavedThreadSummary {
        permission: serde_json::from_str(&policy)
            .ok()
            .and_then(|p| scope(&p, &cwd, folders)),
        token_usage: usage::read(home, id, Path::new(&path)).unwrap_or_else(|error| {
            eprintln!("无法读取历史上下文用量：{:?}", error.kind());
            None
        }),
    }))
}

fn session_home(state: &AppServerState) -> Result<Option<PathBuf>, String> {
    let session = state.session.lock().map_err(|_| "运行环境不可用")?;
    Ok(session.as_ref().map(|session| session.codex_home.clone()))
}

#[tauri::command]
pub async fn read_saved_thread_summary(
    state: State<'_, AppServerState>,
    thread_id: String,
    project_folders: Option<Vec<String>>,
) -> Result<Option<SavedThreadSummary>, String> {
    let Some(home) = session_home(&state)? else {
        return Ok(None);
    };
    tauri::async_runtime::spawn_blocking(move || {
        read_index(
            &home,
            &thread_id,
            project_folders.as_deref().unwrap_or_default(),
        )
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| format!("无法读取会话索引：{e}"))
}

// One local lookup per history page instead of a thread/read round trip for every row.
#[tauri::command]
pub async fn read_saved_thread_forks(
    state: State<'_, AppServerState>,
    thread_ids: Vec<String>,
) -> Result<HashMap<String, Option<String>>, String> {
    if thread_ids.len() > 30 {
        return Err("一次最多查询一页会话的分支来源".into());
    }
    let Some(home) = session_home(&state)? else {
        return Ok(HashMap::new());
    };
    tauri::async_runtime::spawn_blocking(move || forks::read(&home, thread_ids))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("无法读取会话索引：{e}"))
}

#[cfg(test)]
mod tests {
    use super::{SavedPermission::*, *};
    use serde_json::json;

    #[test]
    fn reads_only_the_requested_thread_without_creating_or_updating_the_index() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join("state_5.sqlite");
        assert!(read_index(home.path(), "a", &[]).is_err());
        assert!(!path.exists());
        let db = Connection::open(&path).unwrap();
        db.execute_batch(
            r#"
            CREATE TABLE threads(id TEXT PRIMARY KEY, sandbox_policy TEXT, cwd TEXT, rollout_path TEXT DEFAULT '');
            INSERT INTO threads(id,sandbox_policy,cwd) VALUES ('a','{"type":"disabled"}','project'),
                ('b','{"type":"read-only"}','project'), ('c','invalid','project');
        "#,
        )
        .unwrap();
        let read = |id| {
            read_index(home.path(), id, &[])
                .unwrap()
                .and_then(|row| row.permission)
        };
        assert_eq!(read("a"), Some(Full));
        assert_eq!(read("b"), Some(Read));
        assert_eq!(read("c"), None);
        assert_eq!(read("missing"), None);
        db.execute(
            "UPDATE threads SET sandbox_policy = ?1 WHERE id = 'a'",
            [r#"{"type":"workspace-write"}"#],
        )
        .unwrap();
        assert_eq!(read("a"), Some(Workspace));
    }

    #[test]
    fn returns_only_the_selected_threads_permission_and_usage_even_if_one_is_missing() {
        let home = tempfile::tempdir().unwrap();
        let db = Connection::open(home.path().join("state_5.sqlite")).unwrap();
        db.execute_batch("CREATE TABLE threads(id TEXT PRIMARY KEY, sandbox_policy TEXT, cwd TEXT, rollout_path TEXT)").unwrap();
        let dir = home.path().join("sessions");
        std::fs::create_dir(&dir).unwrap();
        let path = dir.join("rollout-date-a_revision.jsonl");
        std::fs::write(&path, r#"{"type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"total_tokens":33800},"last_token_usage":{"total_tokens":22400},"model_context_window":258400},"rate_limits":{"other":0}}}"#).unwrap();
        for id in ["a", "b"] {
            db.execute(
                "INSERT INTO threads VALUES (?1, 'invalid', 'project', ?2)",
                (id, path.to_str().unwrap()),
            )
            .unwrap();
        }
        let summary = |id| serde_json::to_value(read_index(home.path(), id, &[]).unwrap()).unwrap();
        assert_eq!(
            summary("a"),
            json!({
                "permission": null,
                "tokenUsage": { "total": {"totalTokens":33800}, "last": {"totalTokens":22400}, "modelContextWindow":258400 }
            })
        );
        assert!(summary("b")["tokenUsage"].is_null());
        db.execute(
            "UPDATE threads SET sandbox_policy = ?1 WHERE id = 'a'",
            [r#"{"type":"disabled"}"#],
        )
        .unwrap();
        std::fs::remove_file(&path).unwrap();
        assert_eq!(summary("a"), json!({"permission":"full","tokenUsage":null}));
    }

    #[test]
    fn recognizes_managed_scopes_and_keeps_extra_writes_or_network_custom() {
        let cwd = r"\\?\C:\project";
        let scope = |policy: &Value, cwd: &str| super::scope(policy, cwd, &[]);
        let mut policy = json!({
            "type":"managed","network":"restricted",
            "file_system":{"type":"restricted","entries":[
                {"path":{"type":"special","value":{"kind":"root"}},"access":"read"}
            ]}
        });
        assert_eq!(scope(&policy, cwd), Some(Read));
        policy["network"] = json!("enabled");
        assert_eq!(scope(&policy, cwd), Some(Custom));
        policy["network"] = json!("restricted");
        let entries = policy["file_system"]["entries"].as_array_mut().unwrap();
        entries.push(json!({"path":{"type":"path","path":r"C:\project"},"access":"write"}));
        entries.push(json!({"path":{"type":"special","value":{"kind":"tmpdir"}},"access":"write"}));
        entries.push(json!({"path":{"type":"path","path":r"C:\project\.git"},"access":"read"}));
        assert_eq!(scope(&policy, cwd), Some(Workspace));
        assert_eq!(scope(&policy, "other"), Some(Custom));
        policy["file_system"]["entries"]
            .as_array_mut()
            .unwrap()
            .push(json!({"path":{"type":"path","path":r"D:\notes"},"access":"write"}));
        let folders = ["d:/NOTES/".to_owned(), "C:/project".to_owned()];
        assert_eq!(super::scope(&policy, cwd, &folders), Some(Workspace));
        assert_eq!(scope(&policy, cwd), Some(Custom));
        assert_eq!(super::scope(&policy, "other", &folders), Some(Custom));
        policy["file_system"]["entries"]
            .as_array_mut()
            .unwrap()
            .push(json!({"path":{"type":"path","path":r"D:\unrelated"},"access":"write"}));
        assert_eq!(super::scope(&policy, cwd, &folders), Some(Custom));
        assert_eq!(scope(&json!({"type":"future"}), cwd), None);
        assert_eq!(
            scope(
                &json!({"type":"workspace-write","writable_roots":["other"]}),
                cwd
            ),
            Some(Custom)
        );
        assert_eq!(
            scope(&json!({"type":"external-sandbox"}), cwd),
            Some(Custom)
        );
    }
}
