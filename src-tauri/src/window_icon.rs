use tauri::{Manager, WebviewWindow, image::Image};
use windows::{
    Win32::{
        Foundation::{HINSTANCE, LPARAM, WPARAM},
        System::LibraryLoader::GetModuleHandleW,
        UI::WindowsAndMessaging::{
            IMAGE_ICON, LR_DEFAULTSIZE, LR_SHARED, LoadImageW, SendMessageW, WM_SETICON,
        },
    },
    core::PCWSTR,
};

pub fn set_taskbar_icon(window: &WebviewWindow) -> Result<(), Box<dyn std::error::Error>> {
    let hwnd = window.hwnd()?;
    // Tao sets only ICON_SMALL. Windows needs ICON_BIG for the running taskbar button.
    // Tauri embeds the application ICO as resource 32512; LR_SHARED keeps it alive
    // with the executable module, so the window never holds a freed icon handle.
    unsafe {
        let module = GetModuleHandleW(None)?;
        let icon = LoadImageW(
            Some(HINSTANCE(module.0)),
            PCWSTR(32512_usize as *const u16),
            IMAGE_ICON,
            0,
            0,
            LR_DEFAULTSIZE | LR_SHARED,
        )?;
        SendMessageW(hwnd, WM_SETICON, Some(WPARAM(1)), Some(LPARAM(icon.0 as isize)));
    }
    Ok(())
}

const SLOTS: u32 = 12;
const SIZE: usize = 48;
static MARK: Image<'static> = tauri::include_image!("icons/32x32.png");

fn attention_icon(count: u32, tray: bool) -> Image<'static> {
    let mut pixels = vec![0; SIZE * SIZE * 4];
    // A pinned taskbar button owns its base icon. Windows positions the transparent
    // overlay in a corner, while the tray needs a complete image around the mark.
    if tray {
        let width = MARK.width() as usize;
        let inset = (SIZE - width) / 2;
        for (y, row) in MARK.rgba().chunks_exact(width * 4).enumerate() {
            let start = ((y + inset) * SIZE + inset) * 4;
            pixels[start..start + row.len()].copy_from_slice(row);
        }
    }
    let (start_degrees, orbit) = if tray { (-45.0, 20.0) } else { (-150.0, 17.5) };
    let slots = count.min(SLOTS);
    for i in 0..slots {
        let angle = (start_degrees + 360.0 * i as f32 / SLOTS as f32).to_radians();
        let cx = SIZE as f32 / 2.0 + orbit * angle.cos();
        let cy = SIZE as f32 / 2.0 + orbit * angle.sin();
        let radius = match (tray, slots, i + 1 == slots) {
            (false, 1, _) => 6.8,
            (false, _, true) => 3.9,
            (true, _, false) => 2.7,
            _ => 3.3,
        };
        for (index, pixel) in pixels.as_chunks_mut::<4>().0.iter_mut().enumerate() {
            let x = (index % SIZE) as f32 + 0.5;
            let y = (index / SIZE) as f32 + 0.5;
            let coverage = (radius + 0.5 - (x - cx).hypot(y - cy)).clamp(0.0, 1.0);
            if coverage > 0.0 {
                *pixel = [248, 63, 70, (coverage * 255.0).round() as u8];
            }
        }
    }
    Image::new_owned(pixels, SIZE as u32, SIZE as u32)
}

#[tauri::command]
pub fn set_taskbar_badge(window: WebviewWindow, count: u32) -> Result<(), String> {
    if window.label() != "main" {
        return Err("只能更新主窗口任务栏角标".into());
    }
    let app = window.app_handle();
    let overlay = (count > 0).then(|| attention_icon(count, false));
    let applied = window.set_overlay_icon(overlay);
    if let Some(tray) = app.tray_by_id(crate::window_tray::MAIN_TRAY) {
        let (image, label) = if count == 0 {
            (app.default_window_icon().cloned(), "栖舟".to_owned())
        } else {
            (
                Some(attention_icon(count, true)),
                format!("栖舟 · {count} 个会话未读或待处理"),
            )
        };
        tray.set_icon(image).map_err(|error| error.to_string())?;
        tray.set_tooltip(Some(label))
            .map_err(|error| error.to_string())?;
    }
    applied.map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn taskbar_arc_grows_clockwise_and_stops_at_one_ring() {
        for count in 1..=SLOTS {
            let icon = attention_icon(count, false);
            let red = |x: usize, y: usize| icon.rgba()[(y * SIZE + x) * 4 + 3] > 200;
            assert!(red(8, 15));
            assert_eq!(red(24, 6), count >= 3);
            assert_eq!(red(41, 24), count >= 6);
            assert_eq!(red(24, 41), count >= 9);
            assert_eq!(red(6, 24), count >= 12);
            assert!(!red(24, 24));
        }
        assert_eq!(
            attention_icon(SLOTS, false).rgba(),
            attention_icon(u32::MAX, false).rgba()
        );
    }

    #[test]
    fn tray_preserves_the_original_mark_inside_the_ring() {
        let icon = attention_icon(SLOTS, true);
        let width = MARK.width() as usize;
        let inset = (SIZE - width) / 2;
        for (index, pixel) in MARK.rgba().as_chunks::<4>().0.iter().enumerate() {
            if pixel[3] == 0 {
                continue;
            }
            let x = index % width + inset;
            let y = index / width + inset;
            assert_eq!(icon.rgba().as_chunks::<4>().0[y * SIZE + x], *pixel);
        }
    }
}
