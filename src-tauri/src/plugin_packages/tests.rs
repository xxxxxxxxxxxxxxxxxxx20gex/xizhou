use super::*;
use std::io::{Cursor, Write};
use zip::write::SimpleFileOptions;

fn sample(version: &str) -> source::Files {
    [
        (
            MANIFEST.to_string(),
            json!({"name":"example","version":version,"skills":"./skills/"})
                .to_string()
                .into_bytes(),
        ),
        (
            "skills/demo/SKILL.md".to_string(),
            b"---\nname: demo\ndescription: Sample\n---\nOK".to_vec(),
        ),
    ]
    .into()
}

fn request(candidate: Option<&Pending>, old: Option<&Package>) -> Change {
    Change {
        name: "example".into(),
        previous: old.map(|p| p.digest.clone()),
        candidate: candidate.map(|p| p.package.digest.clone()),
        marketplace_path: candidate.map(|p| display(&p.dir.path().join(INDEX))),
        approved_mcp_digest: None,
    }
}

fn with_service(version: &str, mixed: bool) -> source::Files {
    let mut files = if mixed {
        sample(version)
    } else {
        source::Files::new()
    };
    let mut manifest = json!({"name":"example","version":version,"mcpServers":"./.mcp.json"});
    if mixed {
        manifest["skills"] = json!("./skills/");
    }
    files.insert(MANIFEST.into(), manifest.to_string().into_bytes());
    files.insert(
        services::CONFIG.into(),
        json!({"mcpServers":{"demo":{"command":"node","args":["sample.js",version]}}})
            .to_string()
            .into_bytes(),
    );
    files
}

#[test]
fn service_index_requires_consent_bound_to_each_snapshot() {
    let home = tempfile::tempdir().unwrap();
    let root = home.path().join("xizhou-plugins");
    let mut old: Option<Package> = None;
    for (version, mixed) in [("1", false), ("2", true)] {
        let item = stage(&root, with_service(version, mixed), "local".into()).unwrap();
        let path = item.dir.path().join(INDEX);
        let new = item.package.clone();
        assert_eq!(new.mcp_servers, ["demo"]);
        assert_eq!(new.resources, 0);
        assert!(!serde_json::to_string(&new).unwrap().contains("sample.js"));
        let mut pending = Some(item);
        let attempt = |pending: &mut Option<Pending>, digest: Option<String>, commit| {
            let mut op = request(pending.as_ref(), old.as_ref());
            op.approved_mcp_digest = digest;
            change(&root, pending, op, commit)
        };
        assert!(attempt(&mut pending, None, false).is_err());
        assert!(attempt(&mut pending, old.as_ref().map(|p| p.digest.clone()), true).is_err());
        assert!(!path.exists());
        attempt(&mut pending, Some(new.digest.clone()), false).unwrap();
        assert!(path.exists());
        assert!(attempt(&mut pending, None, true).is_err());
        attempt(&mut pending, Some(new.digest.clone()), true).unwrap();
        assert_eq!(installed(home.path()).unwrap(), std::slice::from_ref(&new));
        old = Some(new);
    }
    change(&root, &mut None, request(None, old.as_ref()), true).unwrap();
    assert!(installed(home.path()).unwrap().is_empty());
}

#[test]
fn invalid_or_changed_launches_never_pass_preflight() {
    let mut files = with_service("1", false);
    for entry in [
        json!({"command": "node", "env": {}}),
        json!({"command": "node", "env_vars":["EXAMPLE"]}),
        json!({"url": "https://example.invalid/mcp"}),
        json!({"command": "node", "args": ["--token", "demo"]}),
        json!({"command": "node", "args": ["${EXAMPLE}"]}),
        json!({"command": "node\nother"}),
        json!({"command": "node", "args": vec!["demo"; 33]}),
    ] {
        files.insert(
            services::CONFIG.into(),
            json!({"mcpServers":{"demo":entry}})
                .to_string()
                .into_bytes(),
        );
        assert!(inspect(&files, String::new()).is_err());
    }
    let mut files = with_service("1", false);
    files.insert("skills/implicit/SKILL.md".into(), b"---".to_vec());
    assert!(inspect(&files, String::new()).is_err());
    let home = tempfile::tempdir().unwrap();
    let root = home.path().join("xizhou-plugins");
    let item = stage(&root, with_service("1", true), "local".into()).unwrap();
    let mut op = request(Some(&item), None);
    op.approved_mcp_digest = op.candidate.clone();
    fs::write(
        item.dir.path().join("plugins/package/.mcp.json"),
        &with_service("2", true)[services::CONFIG],
    )
    .unwrap();
    assert!(change(&root, &mut Some(item), op, false).is_err());
}

#[test]
fn preview_replacement_conflict_and_removal_are_scoped() {
    let home = tempfile::tempdir().unwrap();
    let root = home.path().join("xizhou-plugins");
    let staged = || stage(&root, sample("1.0"), "source".into()).unwrap();
    let first = staged();
    let previous = first.package.clone();
    let mut pending = Some(first);
    let preview = request(pending.as_ref(), None);
    assert!(
        change(&root, &mut pending, preview, false)
            .unwrap()
            .is_none()
    );
    assert!(installed(home.path()).unwrap().is_empty());
    let confirm = request(pending.as_ref(), None);
    change(&root, &mut pending, confirm, true).unwrap();
    assert_eq!(installed(home.path()).unwrap(), vec![previous.clone()]);
    pending = Some(staged());
    let duplicate = request(pending.as_ref(), None);
    assert!(change(&root, &mut pending, duplicate, true).is_err());
    pending = Some(stage(&root, sample("2.0"), "source".into()).unwrap());
    let update = request(pending.as_ref(), Some(&previous));
    assert!(
        change(&root, &mut pending, update, false)
            .unwrap()
            .is_some()
    );
    let update = request(pending.as_ref(), Some(&previous));
    change(&root, &mut pending, update, true).unwrap();
    let current = installed(home.path()).unwrap().remove(0);
    assert_eq!(current.version, "2.0");
    assert!(change(&root, &mut pending, request(None, Some(&previous)), true).is_err());
    change(&root, &mut pending, request(None, Some(&current)), true).unwrap();
    assert!(installed(home.path()).unwrap().is_empty());
}

#[test]
fn unexpected_files_or_permissions_block_changes_and_damaged_receipts_are_reported() {
    let home = tempfile::tempdir().unwrap();
    let root = home.path().join("xizhou-plugins");
    let mut files = sample("1");
    files.insert(".mcp.json".into(), vec![]);
    assert!(stage(&root, files, String::new()).is_err());
    let mut files = sample("1");
    files.insert(
        MANIFEST.into(),
        br#"{"name":"foo","version":"1","skills":"skills","hooks":{}}"#.to_vec(),
    );
    assert!(stage(&root, files, String::new()).is_err());
    let mut pending = Some(stage(&root, sample("1"), String::new()).unwrap());
    let candidate = pending.as_ref().unwrap();
    fs::write(
        candidate
            .dir
            .path()
            .join("plugins/package/skills/extra.txt"),
        "changed",
    )
    .unwrap();
    let install = request(Some(candidate), None);
    assert!(change(&root, &mut pending, install, true).is_err());
    assert!(!root.join("example").exists());
    fs::create_dir(root.join("example")).unwrap();
    fs::write(root.join("example/receipt.json"), "{").unwrap();
    assert!(installed(home.path()).is_err());
}

#[test]
fn managed_index_and_receipt_do_not_reduce_the_package_byte_limit() {
    let home = tempfile::tempdir().unwrap();
    let root = home.path().join("xizhou-plugins");
    let mut files = sample("1");
    let room = 20 * 1024 * 1024 - files.values().map(Vec::len).sum::<usize>();
    files.insert("skills/demo/data.bin".into(), vec![0; room]);
    let item = stage(&root, files, String::new()).unwrap();
    verify(item.dir.path(), &item.package).unwrap();
    fs::write(item.dir.path().join(".agents/unexpected"), []).unwrap();
    assert!(verify(item.dir.path(), &item.package).is_err());
}

#[test]
fn expanded_entry_limit_includes_implicit_directories_but_not_host_files() {
    let home = tempfile::tempdir().unwrap();
    let root = home.path().join("xizhou-plugins");
    let mut files = sample("1");
    // Two files and the .codex-plugin, skills and skills/demo directories.
    for i in 0..995 {
        files.insert(format!("skills/demo/item-{i}"), vec![]);
    }
    let item = stage(&root, files.clone(), String::new()).unwrap();
    verify(item.dir.path(), &item.package).unwrap();
    files.insert("skills/demo/over".into(), vec![]);
    assert!(inspect(&files, String::new()).is_err());
}

#[test]
fn reads_single_zip_root_and_blocks_invalid_entries() {
    let dir = tempfile::tempdir().unwrap();
    let source = dir.path().join("sample.zip");
    for extra in [
        "readme.md",
        "../outside",
        "skills/DOC:bad",
        "C:/dest",
        "con.txt",
    ] {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let entries = sample("1").into_iter().chain([(extra.into(), vec![])]);
        for (name, bytes) in entries {
            zip.start_file(format!("project/{name}"), SimpleFileOptions::default())
                .unwrap();
            zip.write_all(&bytes).unwrap();
        }
        fs::write(&source, zip.finish().unwrap().into_inner()).unwrap();
        assert_eq!(source::local(&source).is_ok(), extra == "readme.md");
    }
}
