use tauri::{
    AppHandle, Emitter, Manager, WebviewWindow, WindowEvent,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_dialog::DialogExt;
use webview2_com::Microsoft::Web::WebView2::Win32::{
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    ICoreWebView2_19,
};
use windows::core::Interface;

pub const MAIN_TRAY: &str = "xizhou.main";
const SHOW: &str = "xizhou.tray.show";
const QUIT: &str = "xizhou.tray.quit";

// Tauri hides the parent HWND. Update WebView2 separately without suspending background tasks.
fn set_webview_visible(main: &WebviewWindow, visible: bool) {
    if let Err(error) = main.with_webview(move |webview| {
        // SAFETY: with_webview runs on the owning UI thread. Earlier WebView2 versions
        // without ICoreWebView2_19 can still hide and restore the main window.
        unsafe {
            let controller = webview.controller();
            if let Err(error) = controller.SetIsVisible(visible) {
                eprintln!("同步主窗口可见性失败：{error}");
            }
            let target = if visible {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
            } else {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
            };
            if let Ok(view) = controller
                .CoreWebView2()
                .and_then(|view| view.cast::<ICoreWebView2_19>())
                && let Err(error) = view.SetMemoryUsageTargetLevel(target)
            {
                eprintln!("调整主窗口内存目标失败：{error}");
            }
        }
    }) {
        eprintln!("无法访问主窗口 WebView：{error}");
    }
}

pub fn show_main(app: &AppHandle) -> Result<(), String> {
    let main = app.get_webview_window("main").ok_or("主窗口不可用")?;
    if main.is_minimized().map_err(|e| e.to_string())? {
        main.unminimize().map_err(|e| e.to_string())?;
    }
    set_webview_visible(&main, true);
    main.show().map_err(|e| e.to_string())?;
    // Explorer recreates the taskbar button after hiding, even if WebView2
    // never lost DOM focus. Ask the main view to reapply its current count.
    if let Err(error) = app.emit_to("main", "taskbar-restore", ()) {
        eprintln!("恢复任务栏角标失败：{error}");
    }
    main.set_focus().map_err(|e| e.to_string())
}

pub(crate) fn restore(app: &AppHandle) {
    if let Err(error) = show_main(app) {
        eprintln!("显示栖舟失败：{error}");
    }
}

fn request_quit(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let result = app.state::<crate::AppServerState>().shutdown(|| {
            app.exit(0);
            Ok(())
        });
        if let Err(error) = result {
            restore(&app);
            app.dialog()
                .message(error)
                .title("暂时无法退出栖舟")
                .show(|_| {});
        }
    });
}

#[tauri::command]
pub fn quit_application(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("只能从主窗口退出栖舟".into());
    }
    request_quit(window.app_handle());
    Ok(())
}

fn build_tray(main: &WebviewWindow) -> Result<TrayIcon, Box<dyn std::error::Error>> {
    let app = main.app_handle();
    let icon = app.default_window_icon().ok_or("缺少栖舟图标")?;
    let show = MenuItem::with_id(app, SHOW, "显示栖舟", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, QUIT, "退出栖舟", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;
    let tray = TrayIconBuilder::with_id(MAIN_TRAY)
        .icon(icon.clone())
        .tooltip("栖舟")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            SHOW => restore(app),
            QUIT => request_quit(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                restore(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(tray)
}

pub fn install(main: &WebviewWindow) {
    let tray = build_tray(main)
        .map_err(|error| eprintln!("系统托盘不可用：{error}"))
        .ok();
    let window = main.clone();
    main.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            // Explorer can be unavailable even after a successful tray build.
            let available = tray
                .as_ref()
                .is_some_and(|icon| matches!(icon.rect(), Ok(Some(_))));
            if available {
                match window.hide() {
                    Ok(()) => {
                        set_webview_visible(&window, false);
                        return;
                    }
                    Err(error) => eprintln!("隐藏主窗口失败：{error}"),
                }
            }
            if let Err(error) = window.minimize() {
                eprintln!("最小化主窗口失败：{error}");
            }
        }
    });
}
