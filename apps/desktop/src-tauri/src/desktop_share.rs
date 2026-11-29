use tauri::{Url, WebviewWindow};

fn web_link(raw: &str) -> Option<Url> {
    if raw.len() > 2048
        || raw.trim() != raw
        || raw.chars().any(|c| c.is_control() || c == '\\')
    {
        return None;
    }
    let url = Url::parse(raw).ok()?;
    (matches!(url.scheme(), "http" | "https")
        && url.host().is_some()
        && url.username().is_empty()
        && url.password().is_none())
        .then_some(url)
}

#[tauri::command]
pub async fn share_desktop_link(
    window: WebviewWindow,
    url: String,
    title: Option<String>,
    text: Option<String>,
) -> bool {
    if window.label() != "main"
        || !window.url().is_ok_and(|url| url.origin() == super::configured_origin().origin())
    {
        return false;
    }
    let Some(url) = web_link(&url) else { return false };
    let title = title.filter(|value| !value.trim().is_empty()).unwrap_or_else(|| "Zyx Academy".into());
    if title.len() > 512 || title.chars().any(char::is_control)
        || text.as_ref().is_some_and(|value| value.len() > 4096 || value.contains('\0'))
    {
        return false;
    }
    #[cfg(not(windows))]
    {
        let _ = (url, title, text);
        false
    }
    #[cfg(windows)]
    {
        let (sender, receiver) = std::sync::mpsc::sync_channel(1);
        let owner = window.clone();
        if window.run_on_main_thread(move || {
            let shown = windows_share::show(&owner, url, title, text).is_ok();
            let _ = sender.send(shown);
        }).is_err() {
            return false;
        }
        tauri::async_runtime::spawn_blocking(move || receiver.recv().unwrap_or(false))
            .await.unwrap_or(false)
    }
}

#[cfg(windows)]
mod windows_share {
    use std::{cell::RefCell, sync::{Arc, Mutex}, time::{Duration, Instant}};
    use tauri::{Url, WebviewWindow};
    use windows::{
        core::{factory, Error, HSTRING, HRESULT, Result},
        ApplicationModel::DataTransfer::{DataRequestedEventArgs, DataTransferManager},
        Foundation::{TypedEventHandler, Uri},
        Win32::{
            Foundation::HWND,
            System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_SINGLETHREADED},
            UI::Shell::IDataTransferManagerInterop,
        },
    };

    struct Payload {
        uri: String,
        title: String,
        text: Option<String>,
        created_at: Instant,
    }

    struct ShareState {
        manager: DataTransferManager,
        token: i64,
        pending: Arc<Mutex<Option<Payload>>>,
        _apartment: Apartment,
    }

    struct Apartment;

    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe { RoUninitialize() };
        }
    }

    impl Drop for ShareState {
        fn drop(&mut self) {
            let _ = self.manager.RemoveDataRequested(self.token);
        }
    }

    thread_local! {
        static STATE: RefCell<Option<ShareState>> = const { RefCell::new(None) };
    }

    pub fn show(window: &WebviewWindow, url: Url, title: String, text: Option<String>) -> Result<()> {
        let hwnd = HWND(window.hwnd().map_err(|_| Error::from_hresult(HRESULT(0x80004005u32 as i32)))?.0 as _);
        let pending = STATE.with(|state| -> Result<_> {
            let mut state = state.borrow_mut();
            if let Some(state) = state.as_ref() {
                return Ok(Arc::clone(&state.pending));
            }
            unsafe { RoInitialize(RO_INIT_SINGLETHREADED)? };
            let apartment = Apartment;
            let manager_factory = factory::<DataTransferManager, IDataTransferManagerInterop>()?;
            let manager: DataTransferManager = unsafe { manager_factory.GetForWindow(hwnd)? };
            let pending = Arc::new(Mutex::new(None::<Payload>));
            let request_pending = Arc::clone(&pending);
            let token = manager.DataRequested(&TypedEventHandler::<DataTransferManager, DataRequestedEventArgs>::new(move |_, args| {
                let Some(args) = args.as_ref() else { return Ok(()) };
                let Some(payload) = request_pending.lock().ok().and_then(|mut value| value.take()) else { return Ok(()) };
                if payload.created_at.elapsed() > Duration::from_secs(15) { return Ok(()); }
                let data = args.Request()?.Data()?;
                data.Properties()?.SetTitle(&HSTRING::from(payload.title))?;
                data.SetWebLink(&Uri::CreateUri(&HSTRING::from(payload.uri))?)?;
                if let Some(text) = payload.text.filter(|text| !text.is_empty()) {
                    data.SetText(&HSTRING::from(text))?;
                }
                Ok(())
            }))?;
            *state = Some(ShareState { manager, token, pending: Arc::clone(&pending), _apartment: apartment });
            Ok(pending)
        })?;
        let manager_factory = factory::<DataTransferManager, IDataTransferManagerInterop>()?;
        if let Ok(mut current) = pending.lock() {
            *current = Some(Payload { uri: url.to_string(), title, text, created_at: Instant::now() });
        }
        let result = unsafe { manager_factory.ShowShareUIForWindow(hwnd) };
        if result.is_err() {
            if let Ok(mut current) = pending.lock() {
                current.take();
            }
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::web_link;

    #[test]
    fn limits_share_to_bounded_web_links_without_credentials() {
        assert_eq!(web_link("https://example.org/course?q=c#details").unwrap().scheme(), "https");
        assert!(web_link("http://example.org").is_some());
        for value in [" file:///tmp/a", "file:///tmp/a", "javascript:noop", "zyxacademy://courses/x", "https://name:secret@example.org", "https://example.org/\n", "https://example.org/\\file"] {
            assert!(web_link(value).is_none(), "{value:?}");
        }
        assert!(web_link(&format!("https://example.org/{}", "a".repeat(2048))).is_none());
    }
}
