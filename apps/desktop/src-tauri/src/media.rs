//! Now Playing and the media keys: on macOS through MPNowPlayingInfoCenter and
//! MPRemoteCommandCenter (see `macos/nowplaying.m`). Keys pressed reach the web UI as
//! `media-key` events ({ command, position }). Elsewhere the web UI's own media session applies.

use tauri::AppHandle;

/// What plays here, for Now Playing; `state`: `playing`, `paused` or `none`.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn media_update(
    title: String,
    artist: String,
    duration: f64,
    position: f64,
    state: String,
    next: bool,
    previous: bool,
) {
    imp::update(&title, &artist, duration, position, &state, next, previous)
}

/// Takes the keyboard's media keys directly while Lithium is open (they no longer reach other
/// apps), or gives them back; false when macOS doesn't allow it yet (it asks for Accessibility).
#[tauri::command]
pub fn media_capture(on: bool) -> bool {
    imp::capture(on)
}

/// Listens to the media keys and Now Playing's controls (once, at start).
pub fn install(app: &AppHandle) {
    imp::install(app)
}

#[cfg(target_os = "macos")]
mod imp {
    use std::ffi::{CStr, CString, c_char};
    use std::sync::OnceLock;
    use tauri::{AppHandle, Emitter};

    unsafe extern "C" {
        fn lithium_media_install(key: extern "C" fn(*const c_char, f64));
        fn lithium_media_capture(on: bool, key: extern "C" fn(*const c_char, f64)) -> bool;
        fn lithium_media_update(
            title: *const c_char,
            artist: *const c_char,
            duration: f64,
            position: f64,
            state: i32,
            next: bool,
            previous: bool,
        );
    }

    static APP: OnceLock<AppHandle> = OnceLock::new();

    #[derive(Clone, serde::Serialize)]
    struct Key {
        command: String,
        position: f64,
    }

    extern "C" fn key(command: *const c_char, position: f64) {
        // SAFETY: a NUL-terminated string from Objective-C, valid during this call.
        let command = unsafe { CStr::from_ptr(command) }
            .to_string_lossy()
            .into_owned();
        let at = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_millis() % 100_000);
        let from = if position < 0.0 {
            "keyboard"
        } else {
            "now playing"
        };
        eprintln!("media key: {command} from {from} at {at} ms");
        if let Some(app) = APP.get() {
            let _ = app.emit_to(
                "main",
                "media-key",
                Key {
                    command,
                    position: position.max(0.0),
                },
            );
        }
    }

    pub fn capture(on: bool) -> bool {
        // SAFETY: `key` lives for the program; the tap runs on the main run loop.
        unsafe { lithium_media_capture(on, key) }
    }

    pub fn install(app: &AppHandle) {
        if APP.set(app.clone()).is_ok() {
            // SAFETY: `key` lives for the program.
            unsafe { lithium_media_install(key) }
        }
    }

    pub fn update(
        title: &str,
        artist: &str,
        duration: f64,
        position: f64,
        state: &str,
        next: bool,
        previous: bool,
    ) {
        let c = |s: &str| CString::new(s.replace('\0', "")).unwrap_or_default();
        let state = match state {
            "playing" => 1,
            "paused" => 2,
            _ => 0,
        };
        let (title, artist) = (c(title), c(artist));
        // SAFETY: valid C strings, copied before returning.
        unsafe {
            lithium_media_update(
                title.as_ptr(),
                artist.as_ptr(),
                duration,
                position,
                state,
                next,
                previous,
            )
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    use tauri::AppHandle;
    pub fn install(_app: &AppHandle) {}
    pub fn capture(_on: bool) -> bool {
        false
    }
    pub fn update(
        _title: &str,
        _artist: &str,
        _duration: f64,
        _position: f64,
        _state: &str,
        _next: bool,
        _previous: bool,
    ) {
    }
}
