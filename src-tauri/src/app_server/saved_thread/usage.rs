use crate::codex_home::display;
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Component, Path};

const FIRST_BLOCK: usize = 16 * 1024;
const MAX_TAIL: usize = 2 * 1024 * 1024;

// The toolbar needs only these three fields from Core's token_count.info.
#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all(serialize = "camelCase"))]
pub(super) struct TokenUsage {
    #[serde(rename(deserialize = "last_token_usage"))]
    last: Count,
    #[serde(rename(deserialize = "total_token_usage"))]
    total: Count,
    model_context_window: Option<u64>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all(serialize = "camelCase"))]
struct Count {
    total_tokens: u64,
}

#[derive(Deserialize)]
struct Record<'a> {
    #[serde(rename = "type")]
    kind: &'a str,
    #[serde(borrow)]
    payload: Payload<'a>,
}

#[derive(Deserialize)]
struct Payload<'a> {
    #[serde(rename = "type")]
    kind: Option<&'a str>,
    info: Option<TokenUsage>,
}

pub(super) fn read(home: &Path, id: &str, path: &Path) -> io::Result<Option<TokenUsage>> {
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
    read_tail(&mut File::open(file)?)
}

fn read_tail(file: &mut (impl Read + Seek)) -> io::Result<Option<TokenUsage>> {
    let end = file.seek(SeekFrom::End(0))?;
    let limit = end.saturating_sub(MAX_TAIL as u64);
    let mut pos = end;
    let mut block = FIRST_BLOCK;
    let mut partial = Vec::new();
    while pos > limit {
        let len = block.min((pos - limit) as usize);
        pos -= len as u64;
        file.seek(SeekFrom::Start(pos))?;
        let mut bytes = vec![0; len];
        file.read_exact(&mut bytes)?;
        bytes.extend_from_slice(&partial);
        let mut lines = bytes.split(|b| *b == b'\n');
        // Join a split record with the preceding block before parsing it.
        let head = if pos > 0 { lines.next().unwrap() } else { &[] };
        for line in lines.rev() {
            let Ok(record) = serde_json::from_slice::<Record>(line) else {
                continue;
            };
            match (record.kind, record.payload.kind) {
                ("event_msg", Some("token_count")) if record.payload.info.is_some() => {
                    return Ok(record.payload.info);
                }
                // Don't resurrect the old context if the replacement count is not written yet.
                ("compacted", _)
                | ("event_msg", Some("context_compacted" | "thread_rolled_back")) => {
                    return Ok(None);
                }
                _ => {}
            }
        }
        partial = head.to_vec();
        block *= 4;
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    const COUNT: &str = r#"{"type":"event_msg","payload":{"type":"token_count","info":{"last_token_usage":{"total_tokens":52},"total_token_usage":{"total_tokens":201}}}}"#;
    const COMPACT: &str = r#"{"type":"compacted","payload":{"message":"summary"}}"#;

    #[test]
    fn keeps_only_the_latest_valid_count_since_compaction() {
        let mut data = format!("{COUNT}\n{COMPACT}\n");
        assert!(read_tail(&mut Cursor::new(&data)).unwrap().is_none());
        data.push_str(&COUNT.replace("52", "7"));
        data.push_str(
            "\n{\"type\":\"event_msg\",\"payload\":{\"type\":\"token_count\",\"info\":null}}\n",
        );
        data.push_str("{\"type\":\"event_msg\",\"payload\":");
        let usage = read_tail(&mut Cursor::new(data)).unwrap().unwrap();
        assert_eq!(usage.last.total_tokens, 7);
        assert_eq!(usage.total.total_tokens, 201);
        assert_eq!(usage.model_context_window, None);
    }

    #[test]
    fn reads_across_chunk_boundaries_and_stops_at_the_budget() {
        let head = "x".repeat(MAX_TAIL);
        for suffix in [0, FIRST_BLOCK - 20, FIRST_BLOCK * 5 - 40, 148_000] {
            let data = format!("{head}\n{COUNT}\n{}", "x".repeat(suffix));
            let mut file = Cursor::new(&data);
            assert_eq!(read_tail(&mut file).unwrap().unwrap().last.total_tokens, 52);
            if suffix == 0 {
                assert_eq!(file.position(), data.len() as u64);
            }
        }
        assert!(
            read_tail(&mut Cursor::new(format!("{COUNT}\n{head}")))
                .unwrap()
                .is_none()
        );
    }

    #[test]
    fn never_follows_an_index_path_outside_the_active_history() {
        let home = tempfile::tempdir().unwrap();
        let root = home.path();
        std::fs::create_dir(root.join("sessions")).unwrap();
        let path = root.join("rollout-date-a.jsonl");
        std::fs::write(&path, COUNT).unwrap();
        assert!(read(root, "a", &path).unwrap().is_none());
        assert!(
            read(root, "a", &root.join("sessions/../rollout-date-a.jsonl"))
                .unwrap()
                .is_none()
        );
        std::fs::create_dir(root.join("archived_sessions")).unwrap();
        let archive = root.join("archived_sessions/rollout-date-a.jsonl");
        std::fs::rename(path, &archive).unwrap();
        assert!(read(root, "a", &archive).unwrap().is_some());
    }
}
