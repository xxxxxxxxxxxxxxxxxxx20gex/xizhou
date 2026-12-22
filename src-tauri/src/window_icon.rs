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

// Explorer anchors the overlay to a corner of the pinned button. Start at
// the top edge nearest the app's centre and curve back clear of the blue mark.
const TASKBAR_DOTS: [(f32, f32); SLOTS as usize] = [
    (5.0, 6.5),
    (14.5, 6.5),
    (24.0, 6.5),
    (33.25, 8.0),
    (41.0, 14.0),
    (43.0, 23.0),
    (43.0, 32.0),
    (38.0, 39.5),
    (29.0, 40.0),
    (26.0, 31.5),
    (23.0, 23.0),
    (15.0, 17.0),
];

fn attention_icon(count: u32, tray: bool) -> Image<'static> {
    let mut pixels = vec![0; SIZE * SIZE * 4];
    if tray {
        let width = MARK.width() as usize;
        let inset = (SIZE - width) / 2;
        for (y, row) in MARK.rgba().chunks_exact(width * 4).enumerate() {
            let start = ((y + inset) * SIZE + inset) * 4;
            pixels[start..start + row.len()].copy_from_slice(row);
        }
    }
    let slots = count.min(SLOTS);
    for i in 0..slots {
        let (cx, cy) = if tray {
            let angle = std::f32::consts::TAU * i as f32 / SLOTS as f32;
            let center = SIZE as f32 / 2.0;
            (center + 20.0 * angle.sin(), center - 20.0 * angle.cos())
        } else {
            TASKBAR_DOTS[i as usize]
        };
        let radius = match (tray, slots, i + 1 == slots) {
            (false, 1, _) => 5.0,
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

    fn red(icon: &Image<'_>, x: usize, y: usize) -> bool {
        let pixel = &icon.rgba()[(y * SIZE + x) * 4..];
        pixel[..3] == [248, 63, 70] && pixel[3] > 128
    }

    #[test]
    fn tray_starts_at_noon_and_taskbar_starts_at_the_innermost_top_edge() {
        for count in 0..=SLOTS {
            let tray = attention_icon(count, true);
            let taskbar = attention_icon(count, false);
            assert_eq!(red(&tray, 24, 4), count >= 1);
            assert_eq!(red(&tray, 34, 7), count >= 2);
            assert_eq!(red(&tray, 44, 24), count >= 4);
            assert_eq!(red(&tray, 24, 44), count >= 7);
            assert_eq!(red(&tray, 4, 24), count >= 10);
            assert_eq!(red(&tray, 14, 7), count == 12);
            assert_eq!(red(&taskbar, 5, 6), count >= 1);
            assert_eq!(red(&taskbar, 14, 6), count >= 2);
            assert_eq!(red(&taskbar, 24, 6), count >= 3);
            assert_eq!(red(&taskbar, 43, 23), count >= 6);
            assert_eq!(red(&taskbar, 29, 40), count >= 9);
            assert_eq!(red(&taskbar, 15, 17), count == 12);
        }
    }

    #[test]
    fn dots_remain_separate_and_cap_at_one_ring() {
        for tray in [false, true] {
            for count in 0..=SLOTS {
                let icon = attention_icon(count, tray);
                let mut remaining = (0..SIZE * SIZE)
                    .filter(|i| red(&icon, i % SIZE, i / SIZE))
                    .collect::<std::collections::HashSet<_>>();
                let mut dots = 0;
                while let Some(&start) = remaining.iter().next() {
                    dots += 1;
                    let mut pending = vec![start];
                    while let Some(i) = pending.pop() {
                        if !remaining.remove(&i) {
                            continue;
                        }
                        pending.extend([i.wrapping_sub(SIZE), i + SIZE]);
                        if i % SIZE > 0 {
                            pending.push(i - 1);
                        }
                        if i % SIZE < SIZE - 1 {
                            pending.push(i + 1);
                        }
                    }
                }
                assert_eq!(dots, count);
            }
            assert_eq!(
                attention_icon(SLOTS, tray).rgba(),
                attention_icon(u32::MAX, tray).rgba()
            );
        }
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
