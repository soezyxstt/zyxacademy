use tauri::{AppHandle, WebviewWindow};

fn trusted_window(window: &WebviewWindow) -> bool {
    window.label() == "main"
        && window.url().is_ok_and(|url| url.origin() == super::configured_origin().origin())
}

#[tauri::command]
pub fn get_desktop_background_notifications(app: AppHandle, window: WebviewWindow) -> bool {
    if !trusted_window(&window) { return false; }
    #[cfg(windows)]
    return windows::enabled(&app);
    #[cfg(not(windows))]
    { let _ = app; false }
}

#[tauri::command]
pub fn set_desktop_background_notifications(app: AppHandle, window: WebviewWindow, enabled: bool) -> Result<bool, String> {
    if !trusted_window(&window) { return Err("DESKTOP_BACKGROUND_ORIGIN".into()); }
    #[cfg(windows)]
    return windows::set(&app, enabled);
    #[cfg(not(windows))]
    { let _ = (app, enabled); Ok(false) }
}

pub fn install(app: &AppHandle, window: &WebviewWindow) {
    #[cfg(windows)]
    windows::install(app, window);
    #[cfg(not(windows))]
    let _ = (app, window);
}

#[cfg(windows)]
mod windows {
    use std::{
        fs::{self, OpenOptions},
        io::{Read, Write},
        path::PathBuf,
        sync::{atomic::{AtomicBool, Ordering}, Mutex},
    };
    use tauri::{
        menu::{Menu, MenuItem}, tray::TrayIconBuilder, AppHandle, Manager, WebviewWindow, WindowEvent,
    };

    const TRAY_ID: &str = "zyx-background-notifications";
    const OPEN_ID: &str = "zyx-background-open";
    const QUIT_ID: &str = "zyx-background-quit";
    const PREF_FILE: &str = "background-notifications-v1";

    #[derive(Default)]
    struct BackgroundState {
        enabled: AtomicBool,
        change: Mutex<()>,
    }

    fn preference_path(app: &AppHandle) -> Result<PathBuf, String> {
        app.path()
            .app_config_dir()
            .map(|directory| directory.join(PREF_FILE))
            .map_err(|_| "Could not locate desktop preferences".into())
    }

    fn read_preference(app: &AppHandle) -> bool {
        let Ok(path) = preference_path(app) else { return false; };
        let Ok(file) = fs::File::open(path) else { return false; };
        let mut flag = Vec::with_capacity(2);
        // Only the exact marker is valid; invalid or inaccessible settings default to Quit.
        file.take(2).read_to_end(&mut flag).is_ok() && flag == b"1"
    }

    fn persist_preference(app: &AppHandle, value: bool) -> Result<(), String> {
        let path = preference_path(app)?;
        let directory = path.parent().ok_or("Could not locate desktop preferences")?;
        fs::create_dir_all(directory).map_err(|_| "Could not create desktop preferences")?;
        let temporary = directory.join(format!(".{PREF_FILE}-{}.tmp", std::process::id()));
        let result = (|| -> std::io::Result<()> {
            let mut file = OpenOptions::new().create_new(true).write(true).open(&temporary)?;
            file.write_all(if value { b"1" } else { b"0" })?;
            file.sync_all()?;
            drop(file);
            fs::rename(&temporary, &path)
        })();
        if result.is_err() {
            let _ = fs::remove_file(&temporary);
        }
        result.map_err(|_| "Could not save desktop preferences".into())
    }

    fn ensure_tray(app: &AppHandle) -> Result<(), String> {
        if let Some(tray) = app.tray_by_id(TRAY_ID) {
            return tray.set_visible(true).map_err(|_| "Could not show the Windows tray icon".into());
        }
        let open = MenuItem::with_id(app, OPEN_ID, "Open Zyx Academy", true, None::<&str>)
            .map_err(|_| "Could not create the Windows tray menu")?;
        let quit = MenuItem::with_id(app, QUIT_ID, "Quit Zyx Academy", true, None::<&str>)
            .map_err(|_| "Could not create the Windows tray menu")?;
        let menu = Menu::with_items(app, &[&open, &quit]).map_err(|_| "Could not create the Windows tray menu")?;
        let icon = app.default_window_icon().ok_or("Could not load the Windows tray icon")?;
        TrayIconBuilder::with_id(TRAY_ID)
            .icon(icon.clone())
            .tooltip("Zyx Academy")
            .menu(&menu)
            .on_menu_event(|app, event| match event.id().as_ref() {
                OPEN_ID => crate::focus_main_window(app),
                QUIT_ID => app.exit(0),
                _ => {}
            })
            .build(app)
            .map(|_| ())
            .map_err(|_| "Could not create the Windows tray icon".into())
    }

    pub(super) fn enabled(app: &AppHandle) -> bool {
        app.try_state::<BackgroundState>()
            .is_some_and(|state| state.enabled.load(Ordering::Acquire))
    }

    pub(super) fn set(app: &AppHandle, value: bool) -> Result<bool, String> {
        let Some(state) = app.try_state::<BackgroundState>() else { return Ok(false); };
        let _change = state.change.lock().map_err(|_| "Could not update desktop preferences")?;
        if value == state.enabled.load(Ordering::Acquire) { return Ok(value); }
        if value {
            ensure_tray(app)?;
            if let Err(error) = persist_preference(app, true) {
                if let Some(tray) = app.tray_by_id(TRAY_ID) { let _ = tray.set_visible(false); }
                return Err(error);
            }
            state.enabled.store(true, Ordering::Release);
        } else {
            persist_preference(app, false)?;
            state.enabled.store(false, Ordering::Release);
            if let Some(window) = app.get_webview_window("main") {
                if matches!(window.is_visible(), Ok(false)) { crate::focus_main_window(app); }
            }
            if let Some(tray) = app.tray_by_id(TRAY_ID) { let _ = tray.set_visible(false); }
        }
        Ok(value)
    }

    pub(super) fn install(app: &AppHandle, window: &WebviewWindow) {
        app.manage(BackgroundState::default());
        if read_preference(app) && ensure_tray(app).is_ok() {
            app.state::<BackgroundState>().enabled.store(true, Ordering::Release);
        }
        let main_window = window.clone();
        let app = app.clone();
        window.on_window_event(move |event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Keep the existing authenticated inbox WebView alive only for opt-in.
                if enabled(&app) && app.tray_by_id(TRAY_ID).is_some() && main_window.hide().is_ok() {
                    api.prevent_close();
                }
            }
        });
    }
}
