use std::{io::Write, path::Path};
use tauri::{
    WebviewWindow,
    ipc::{InvokeBody, Request},
};
use tauri_plugin_dialog::DialogExt;

const MIB: usize = 1024 * 1024;

// The editor adds the timing chunk immediately after IHDR. Only accept its
// two export formats. The webview never supplies a destination path.
fn export_format(bytes: &[u8]) -> Result<(&'static str, &'static str), String> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        if bytes.len() > 32 * MIB {
            return Err("精灵图超过 32 MiB，请减少帧数".into());
        }
        if bytes.get(12..16) != Some(b"IHDR")
            || bytes.get(37..41) != Some(b"xzFT")
            || !bytes.ends_with(b"IEND\xaeB\x60\x82")
        {
            return Err("精灵图缺少图像或时序信息，请重新生成".into());
        }
        return Ok(("精灵图", "png"));
    }

    #[derive(serde::Deserialize)]
    struct Plan {
        version: u8,
        flows: Vec<serde::de::IgnoredAny>,
    }
    match serde_json::from_slice::<Plan>(bytes) {
        Ok(plan) if plan.version == 1 && !plan.flows.is_empty() => Ok(("桌宠方案", "json")),
        _ => Err("无法导出，请检查桌宠方案格式".into()),
    }
}

fn save(path: &Path, extension: &str, bytes: &[u8]) -> Result<(), String> {
    // Never change the filename after the native overwrite confirmation.
    if !path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case(extension))
    {
        return Err(format!("请使用 .{extension} 扩展名重新保存"));
    }
    let directory = path.parent().ok_or("请选择保存位置")?;
    let mut file = tempfile::NamedTempFile::new_in(directory)
        .map_err(|e| format!("无法在所选文件夹创建文件，请更换位置。{e}"))?;
    file.write_all(bytes)
        .and_then(|_| file.as_file().sync_all())
        .map_err(|e| format!("导出写入失败，请检查磁盘空间。{e}"))?;
    file.persist(path)
        .map_err(|e| format!("保存失败，请检查文件是否被占用。{}", e.error))?;
    Ok(())
}

#[tauri::command]
pub async fn export_file(
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<Option<String>, String> {
    if window.label() != "main" {
        return Err("仅主窗口可导出桌宠文件".into());
    }
    let InvokeBody::Raw(data) = request.body() else {
        return Err("未收到桌宠文件内容".into());
    };
    if data.len() > 48 * MIB {
        return Err("导出文件超过 48 MiB，请减少素材".into());
    }
    let bytes = data.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (name, extension) = export_format(&bytes)?;
        let Some(file) = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title(format!("导出{name}"))
            .add_filter(name, &[extension])
            .set_file_name(format!("xizhou-pet.{extension}"))
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let path = file.into_path().map_err(|e| e.to_string())?;
        save(&path, extension, &bytes)?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_recognizes_timed_sheets_and_workshop_plans() {
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        png.resize(37, 0);
        png.extend_from_slice(b"xzFTIEND\xaeB\x60\x82");
        assert_eq!(export_format(&png).unwrap().1, "png");
        png[37] = 0;
        assert!(export_format(&png).is_err());
        assert!(export_format(br#"{"version":1,"flows":[]}"#).is_err());
        assert!(export_format(b"{}").is_err());
        assert!(export_format(b"").is_err());
        assert_eq!(
            export_format(br#"{"version":1,"flows":[{}]}"#).unwrap().1,
            "json"
        );
    }

    #[test]
    fn saves_exact_bytes_only_to_the_confirmed_filename() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("测试.PNG");
        std::fs::write(&path, b"previous").unwrap();
        assert!(save(&path, "json", b"wrong type").is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"previous");
        save(&path, "png", b"new").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"new");
        let occupied = folder.path().join("folder.png");
        std::fs::create_dir(&occupied).unwrap();
        assert!(save(&occupied, "png", b"invalid target").is_err());
        assert_eq!(folder.path().read_dir().unwrap().count(), 2);
    }
}
