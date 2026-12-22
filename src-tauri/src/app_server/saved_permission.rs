use super::{AppServerState, State};
use crate::codex_home::display;
use rusqlite::{Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
use serde_json::Value;
use std::{path::Path, time::Duration};

// A label for the last persisted sandbox, never a profile to send to Core.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SavedPermission {
    Full,
    Workspace,
    Read,
    Custom,
}

fn scope(policy: &Value, cwd: &str) -> Option<SavedPermission> {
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
    let mut write_project = false;
    let mut write_temp = false;
    let project = display(Path::new(cwd));
    for entry in fs["entries"].as_array()? {
        let path = &entry["path"];
        match (entry["access"].as_str()?, path["type"].as_str()?) {
            ("read", "special") if path["value"]["kind"] == "root" => read_root = true,
            ("read", "path") => (),
            ("write", "path") if display(Path::new(path["path"].as_str()?)) == project => {
                write_project = true
            }
            ("write", "special")
                if matches!(path["value"]["kind"].as_str(), Some("tmpdir" | "slash_tmp")) =>
            {
                write_temp = true
            }
            _ => return Some(Custom),
        }
    }
    Some(match (read_root, write_project, write_temp) {
        (true, true, _) => Workspace,
        (true, false, false) => Read,
        _ => Custom,
    })
}

fn read_index(home: &Path, id: &str) -> rusqlite::Result<Option<SavedPermission>> {
    let db = Connection::open_with_flags(
        home.join("state_5.sqlite"),
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;
    db.busy_timeout(Duration::ZERO)?;
    db.pragma_update(None, "trusted_schema", false)?;
    db.query_row(
        "SELECT sandbox_policy, cwd FROM threads WHERE id = ?1",
        [id],
        |row| {
            let policy: String = row.get(0)?;
            let cwd: String = row.get(1)?;
            Ok(serde_json::from_str(&policy)
                .ok()
                .and_then(|p| scope(&p, &cwd)))
        },
    )
    .optional()
    .map(Option::flatten)
}

#[tauri::command]
pub async fn read_saved_thread_permission(
    state: State<'_, AppServerState>,
    thread_id: String,
) -> Result<Option<SavedPermission>, String> {
    let home = {
        let session = state.session.lock().map_err(|_| "运行环境不可用")?;
        let Some(session) = session.as_ref() else {
            return Ok(None);
        };
        session.codex_home.clone()
    };
    tauri::async_runtime::spawn_blocking(move || read_index(&home, &thread_id))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("无法读取会话权限索引：{e}"))
}

#[cfg(test)]
mod tests {
    use super::{SavedPermission::*, *};
    use serde_json::json;

    #[test]
    fn reads_only_the_requested_thread_without_creating_or_updating_the_index() {
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join("state_5.sqlite");
        assert!(read_index(home.path(), "a").is_err());
        assert!(!path.exists());
        let db = Connection::open(&path).unwrap();
        db.execute_batch(
            r#"
            CREATE TABLE threads(id TEXT PRIMARY KEY, sandbox_policy TEXT, cwd TEXT);
            INSERT INTO threads VALUES ('a','{"type":"disabled"}','project'),
                ('b','{"type":"read-only"}','project'), ('c','invalid','project');
        "#,
        )
        .unwrap();
        let read = |id| read_index(home.path(), id).unwrap();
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
    fn recognizes_managed_scopes_and_keeps_extra_writes_or_network_custom() {
        let cwd = r"\\?\C:\project";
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
