use serde::Serialize;
use tauri::WebviewWindow;

#[derive(Serialize)]
pub struct ShortcutResult {
    status: &'static str,
}

fn trusted(window: &WebviewWindow) -> bool {
    window.label() == "main"
        && window.url().is_ok_and(|url| url.origin() == super::configured_origin().origin())
}

#[tauri::command]
pub fn course_shortcut_supported(window: WebviewWindow) -> bool {
    cfg!(windows) && trusted(&window)
}

#[tauri::command]
pub fn create_course_shortcut(
    window: WebviewWindow,
    course_id: String,
    label: String,
    icon_png: String,
) -> Result<ShortcutResult, String> {
    if !trusted(&window) {
        return Err("COURSE_SHORTCUT_ORIGIN".into());
    }
    #[cfg(not(windows))]
    {
        let _ = (course_id, label, icon_png);
        Ok(ShortcutResult { status: "unsupported" })
    }
    #[cfg(windows)]
    {
        windows_shortcut::create(&window, &course_id, &label, &icon_png)?;
        Ok(ShortcutResult { status: "created" })
    }
}

#[cfg(any(windows, test))]
fn valid_course_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}

#[cfg(windows)]
mod windows_shortcut {
    use super::valid_course_id;
    use base64::{engine::general_purpose::STANDARD, Engine};
    use sha2::{Digest, Sha256};
    use std::{ffi::OsStr, io::{Cursor, Write}, os::windows::ffi::OsStrExt};
    use tauri::{Manager, Url, WebviewWindow};
    use windows::{
        core::{Interface, PCWSTR},
        Win32::{
            System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED},
            UI::Shell::{IShellLinkW, ShellLink},
        },
    };

    struct ComGuard;
    impl Drop for ComGuard {
        fn drop(&mut self) {
            unsafe { CoUninitialize() };
        }
    }

    fn wide(s: &OsStr) -> Vec<u16> {
        s.encode_wide().chain(std::iter::once(0)).collect()
    }

    fn png_to_ico(encoded: &str) -> Result<Vec<u8>, ()> {
        if encoded.len() > 262_144 { return Err(()); }
        let png = STANDARD.decode(encoded).map_err(|_| ())?;
        let mut decoder = png::Decoder::new(Cursor::new(&png));
        decoder.set_limits(png::Limits { bytes: 512 * 1024 });
        let mut reader = decoder.read_info().map_err(|_| ())?;
        let info = reader.info();
        let (width, height) = (info.width, info.height);
        if width != 192 || height != 192 || info.animation_control.is_some() { return Err(()); }
        let mut pixels = vec![0; reader.output_buffer_size().ok_or(())?];
        reader.next_frame(&mut pixels).map_err(|_| ())?;
        let mut ico = vec![0, 0, 1, 0, 1, 0, width as u8, height as u8, 0, 0, 1, 0, 32, 0];
        ico.extend((png.len() as u32).to_le_bytes());
        ico.extend(22u32.to_le_bytes());
        ico.extend(png);
        Ok(ico)
    }

    pub fn create(window: &WebviewWindow, id: &str, label: &str, icon: &str) -> Result<(), String> {
        let label = label.trim();
        if !valid_course_id(id) || label.is_empty() || label.encode_utf16().count() > 120 || label.chars().any(char::is_control) {
            return Err("COURSE_SHORTCUT_INVALID".into());
        }

        let ico = png_to_ico(icon).map_err(|_| "COURSE_SHORTCUT_ICON")?;
        let scheme = crate::deep_link_scheme();
        let target = format!("{scheme}://courses/{id}");
        let origin = crate::configured_origin();
        if Url::parse(&target).ok().and_then(|url| crate::resolve_deep_link_target(&origin, &url, scheme)).is_none() {
            return Err("COURSE_SHORTCUT_INVALID".into());
        }

        let path = window.app_handle().path();
        let desktop = path.desktop_dir().map_err(|_| "COURSE_SHORTCUT_DESKTOP")?;
        let icon_dir = path.app_local_data_dir().map_err(|_| "COURSE_SHORTCUT_DATA")?.join("course-shortcut-icons");
        std::fs::create_dir_all(&icon_dir).map_err(|_| "COURSE_SHORTCUT_DATA")?;
        let id_hash = format!("{:x}", Sha256::digest(id.as_bytes()));
        let icon_path = icon_dir.join(format!("{id_hash}-{:x}.ico", Sha256::digest(&ico)));
        let mut icon_temp = tempfile::NamedTempFile::new_in(&icon_dir).map_err(|_| "COURSE_SHORTCUT_DATA")?;
        icon_temp.write_all(&ico).map_err(|_| "COURSE_SHORTCUT_DATA")?;
        icon_temp.persist(&icon_path).map_err(|_| "COURSE_SHORTCUT_DATA")?;

        let filename_title: String = label.chars()
            .map(|c| if matches!(c, '/' | '\\' | '<' | '>' | ':' | '"' | '|' | '?' | '*') { '_' } else { c })
            .collect();
        let filename_title = filename_title.trim_matches(['.', ' ']);
        let filename_title = if filename_title.is_empty() { "Course" } else { filename_title };
        let channel_mark = if crate::build_channel() == "nightly" { "Zyx Nightly" } else { "Zyx" };
        // The stable suffix prevents collisions across courses with the same title.
        // A renamed title can produce a new shortcut; never delete user desktop files.
        let shortcut_path = desktop.join(format!("{filename_title} ({channel_mark}) [{}].lnk", &id_hash[..12]));
        let executable = std::env::current_exe().map_err(|_| "COURSE_SHORTCUT_EXECUTABLE")?;
        let exe = wide(executable.as_os_str());
        let args = wide(OsStr::new(&target));
        let desc = wide(OsStr::new(label));
        let icon_file = wide(icon_path.as_os_str());
        let dest = wide(shortcut_path.as_os_str());
        // COM status is scoped to this invocation's thread. The shell link is released before the guard.
        let save = || -> windows::core::Result<()> {
            unsafe {
                CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
                let _com = ComGuard;
                let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
                link.SetPath(PCWSTR(exe.as_ptr()))?;
                link.SetArguments(PCWSTR(args.as_ptr()))?;
                link.SetDescription(PCWSTR(desc.as_ptr()))?;
                link.SetIconLocation(PCWSTR(icon_file.as_ptr()), 0)?;
                link.cast::<IPersistFile>()?.Save(PCWSTR(dest.as_ptr()), true)
            }
        };
        save().map_err(|_| "COURSE_SHORTCUT_WRITE".into())
    }
}

#[cfg(test)]
mod tests {
    use super::valid_course_id;
    #[test]
    fn validates_course_identifier() {
        assert!(valid_course_id("abc-123_DEF"));
        for invalid in ["", ".", "../course", "course/name", "course%2fname", "course?x", "course#x", "c x", "α"] {
            assert!(!valid_course_id(invalid));
        }
        assert!(!valid_course_id(&"a".repeat(129)));
    }
}
