use std::{
    collections::VecDeque,
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant, SystemTime},
};
use tauri::{Emitter, Manager, WebviewWindow};
use tauri_plugin_opener::OpenerExt;
use windows::{
    Data::Xml::Dom::XmlDocument,
    Foundation::{DateTime, IReference, PropertyValue, TypedEventHandler},
    UI::Notifications::{
        NotificationSetting, ToastNotification, ToastNotificationManager, ToastNotifier,
    },
    core::{HSTRING, IInspectable, Interface},
};

const TTL: Duration = Duration::from_secs(15 * 60);

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Approval,
    Question,
    Completed,
    Failed,
}

impl Kind {
    fn xml(self) -> String {
        let title = match self {
            Self::Approval => "任务需要确认",
            Self::Question => "任务等待回答",
            Self::Completed => "任务已完成",
            Self::Failed => "任务执行失败",
        };
        format!(
            r#"<toast><visual><binding template="ToastGeneric"><text>栖舟</text><text>{title}</text></binding></visual><audio silent="true"/></toast>"#
        )
    }
}

struct Pending {
    toast: ToastNotification,
    notifier: ToastNotifier,
    handler: i64,
    expires: Instant,
}

impl Drop for Pending {
    fn drop(&mut self) {
        let _ = self.toast.RemoveActivated(self.handler);
        let _ = self.notifier.Hide(&self.toast);
    }
}

// Keep the callback alive while the app is in the tray. No thread or request data
// crosses the Windows notification boundary.
#[derive(Default)]
pub struct Notifications(Mutex<VecDeque<Pending>>);

impl Notifications {
    pub fn clear(&self) {
        if let Ok(mut entries) = self.0.lock() {
            entries.clear();
        }
    }
}

fn notifier(app: &tauri::AppHandle) -> windows::core::Result<ToastNotifier> {
    ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(&app.config().identifier))
}

#[tauri::command]
pub fn restore_task_window(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("只能从主窗口返回任务".into());
    }
    crate::window_tray::show_main(window.app_handle())
}

#[tauri::command]
pub fn task_notifications_enabled(window: WebviewWindow) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("只能从主窗口查看通知权限".into());
    }
    notifier(window.app_handle())
        .and_then(|service| service.Setting())
        .map(|setting| setting == NotificationSetting::Enabled)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn open_notification_settings(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("只能从主窗口打开系统设置".into());
    }
    window
        .app_handle()
        .opener()
        .open_url("ms-settings:notifications", None::<&str>)
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn show_task_notification(
    window: WebviewWindow,
    kind: Kind,
    token: [u32; 2],
) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("只能从主窗口发送任务提醒".into());
    }
    if window.is_visible().map_err(|e| e.to_string())?
        && !window.is_minimized().map_err(|e| e.to_string())?
        && window.is_focused().map_err(|e| e.to_string())?
    {
        return Ok(false);
    }
    show(window.app_handle(), kind, token).map_err(|e| e.to_string())
}

fn show(app: &tauri::AppHandle, kind: Kind, token: [u32; 2]) -> windows::core::Result<bool> {
    let notifier = notifier(app)?;
    if notifier.Setting()? != NotificationSetting::Enabled {
        return Ok(false);
    }
    let xml = XmlDocument::new()?;
    xml.LoadXml(&HSTRING::from(kind.xml()))?;
    let toast = ToastNotification::CreateToastNotification(&xml)?;
    let expires = Instant::now() + TTL;
    // WinRT uses 100 ns ticks since 1601-01-01 UTC.
    let since_epoch = (SystemTime::now() + TTL)
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default();
    let date = DateTime {
        UniversalTime: 116_444_736_000_000_000 + (since_epoch.as_nanos() / 100) as i64,
    };
    let expiry: IReference<DateTime> = PropertyValue::CreateDateTime(date)?.cast()?;
    toast.SetExpirationTime(&expiry)?;
    let handle = app.clone();
    let used = AtomicBool::new(false);
    let handler = toast.Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(
        move |_, _| {
            if Instant::now() < expires && !used.swap(true, Ordering::Relaxed) {
                let _ = handle.emit_to("main", "task-notification-open", token);
            }
            Ok(())
        },
    ))?;
    let entry = Pending {
        notifier,
        toast,
        handler,
        expires,
    };
    entry.notifier.Show(&entry.toast)?;
    let state = app.state::<Notifications>();
    let mut entries = state.0.lock().unwrap_or_else(|error| error.into_inner());
    entries.retain(|entry| entry.expires > Instant::now());
    if entries.len() >= 32 {
        entries.pop_front();
    }
    entries.push_back(entry);
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notification_content_is_limited_to_fixed_event_kinds() {
        for name in ["approval", "question", "completed", "failed"] {
            let kind: Kind = serde_json::from_str(&format!("\"{name}\"")).unwrap();
            assert!(kind.xml().contains("<text>栖舟</text>"));
            assert!(!kind.xml().contains("launch="));
        }
        assert!(serde_json::from_str::<Kind>("\"free text\"").is_err());
    }
}
