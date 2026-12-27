use futures_util::future::{AbortHandle, Abortable};
use std::sync::Mutex;

// 栖舟只有一个主窗口渠道编辑器。用首批结果的 IPC 通道 ID 区分先后两次请求。
#[derive(Default)]
pub struct ProbeState(Mutex<Option<(u32, AbortHandle)>>);

impl ProbeState {
    pub(super) async fn run<T>(
        &self,
        id: u32,
        request: impl Future<Output = Result<T, String>>,
    ) -> Result<T, String> {
        let (handle, registration) = AbortHandle::new_pair();
        let previous = self
            .0
            .lock()
            .map_err(|e| e.to_string())?
            .replace((id, handle));
        if let Some((_, previous)) = previous {
            previous.abort();
        }
        let result = Abortable::new(request, registration).await;
        self.take(id)?;
        result.map_err(|_| "已取消获取模型")?
    }

    fn take(&self, id: u32) -> Result<Option<AbortHandle>, String> {
        let mut active = self.0.lock().map_err(|e| e.to_string())?;
        Ok(active
            .take_if(|(current, _)| *current == id)
            .map(|(_, handle)| handle))
    }

    fn cancel(&self, id: u32) -> Result<(), String> {
        if let Some(handle) = self.take(id)? {
            handle.abort();
        }
        Ok(())
    }
}

#[tauri::command]
pub fn cancel_channel_probe(
    webview: tauri::Webview,
    state: tauri::State<'_, ProbeState>,
    id: u32,
) -> Result<(), String> {
    if webview.label() != "main" {
        return Err("只能从主窗口取消获取模型".into());
    }
    state.cancel(id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::future::{pending, poll_fn};
    use std::task::Poll;

    #[test]
    fn replacing_or_cancelling_drops_pending_work_without_touching_a_newer_request() {
        tauri::async_runtime::block_on(async {
            let state = ProbeState::default();
            let mut old = std::pin::pin!(state.run(1, pending::<Result<(), String>>()));
            let mut new = std::pin::pin!(state.run(2, pending::<Result<(), String>>()));
            poll_fn(|cx| {
                assert!(old.as_mut().poll(cx).is_pending());
                assert!(new.as_mut().poll(cx).is_pending());
                assert!(matches!(old.as_mut().poll(cx), Poll::Ready(Err(_))));
                state.cancel(1).unwrap();
                assert!(new.as_mut().poll(cx).is_pending());
                state.cancel(2).unwrap();
                assert!(matches!(new.as_mut().poll(cx), Poll::Ready(Err(_))));
                Poll::Ready(())
            })
            .await;
            assert!(state.0.lock().unwrap().is_none());
            assert_eq!(state.run(3, async { Ok(42) }).await.unwrap(), 42);
            assert!(state.0.lock().unwrap().is_none());
        });
    }
}
