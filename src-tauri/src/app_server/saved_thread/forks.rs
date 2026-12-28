use super::{open_index, open_rollout};
use rusqlite::OptionalExtension;
use serde::Deserialize;
use std::collections::HashMap;
use std::io::{self, BufRead, BufReader, Read};
use std::path::Path;

// Core stores the immutable fork edge in the first session_meta record, not the list index.
const MAX_HEADER: u64 = 256 * 1024;

#[derive(Deserialize)]
struct Header<'a> {
    #[serde(rename = "type")]
    kind: &'a str,
    #[serde(borrow)]
    payload: Origin<'a>,
}

#[derive(Deserialize)]
struct Origin<'a> {
    id: &'a str,
    forked_from_id: Option<&'a str>,
}

fn origin(home: &Path, id: &str, path: &Path) -> io::Result<Option<String>> {
    let file = open_rollout(home, id, path)?.ok_or(io::ErrorKind::InvalidData)?;
    let mut line = Vec::new();
    BufReader::new(file)
        .take(MAX_HEADER)
        .read_until(b'\n', &mut line)?;
    let header: Header = serde_json::from_slice(&line)?;
    if header.kind != "session_meta" || header.payload.id != id {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(header.payload.forked_from_id.map(str::to_owned))
}

pub(super) fn read(
    home: &Path,
    ids: Vec<String>,
) -> rusqlite::Result<HashMap<String, Option<String>>> {
    let db = open_index(home)?;
    let mut query = db.prepare("SELECT rollout_path FROM threads WHERE id = ?1")?;
    let mut parents = HashMap::new();
    for id in ids {
        let path = query
            .query_row([&id], |row| row.get::<_, String>(0))
            .optional()?;
        let Some(path) = path else { continue };
        match origin(home, &id, Path::new(&path)) {
            Ok(parent) => {
                parents.insert(id, parent);
            }
            Err(error) => eprintln!("无法读取会话分支来源：{:?}", error.kind()),
        }
    }
    Ok(parents)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;
    use serde_json::json;
    use std::fs;

    #[test]
    fn reads_only_matching_headers_and_distinguishes_roots_from_missing_records() {
        let home = tempfile::tempdir().unwrap();
        let root = home.path();
        let db = Connection::open(root.join("state_5.sqlite")).unwrap();
        db.execute_batch("CREATE TABLE threads(id TEXT PRIMARY KEY, rollout_path TEXT)")
            .unwrap();
        fs::create_dir(root.join("sessions")).unwrap();
        fs::create_dir(root.join("archived_sessions")).unwrap();
        for (id, folder, header) in [
            ("p", "sessions", json!({"id":"p"})),
            ("a", "sessions", json!({"id":"a", "forked_from_id":"p"})),
            (
                "b",
                "archived_sessions",
                json!({"id":"b", "forked_from_id":"a"}),
            ),
            (
                "other",
                "sessions",
                json!({"id":"other", "forked_from_id":"p"}),
            ),
            ("wrong", "sessions", json!({"id":"a", "forked_from_id":"p"})),
            ("outside", "", json!({"id":"outside", "forked_from_id":"p"})),
            (
                "huge",
                "sessions",
                json!({"id":"huge", "data":"x".repeat(MAX_HEADER as usize)}),
            ),
        ] {
            let path = root.join(folder).join(format!("rollout-date-{id}.jsonl"));
            let row = json!({"type":"session_meta", "payload":header});
            fs::write(&path, format!("{row}\ninvalid later record")).unwrap();
            db.execute(
                "INSERT INTO threads VALUES (?1, ?2)",
                (id, path.to_str().unwrap()),
            )
            .unwrap();
        }
        let ids = ["p", "a", "wrong", "outside", "missing", "huge", "b"].map(String::from);
        let parents = read(root, ids.into()).unwrap();
        assert_eq!(json!(parents), json!({"p":null,"a":"p","b":"a"}));
    }
}
