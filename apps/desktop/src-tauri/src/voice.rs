//! Speech to text for voice commands: on macOS the Speech framework (see `macos/voice.m`); the
//! words heard come to the web UI as `voice-heard` events ({ text, final }). Elsewhere: none yet.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
#[derive(Clone, serde::Serialize)]
struct Heard {
    text: String,
    #[serde(rename = "final")]
    done: bool,
    /// Why recognition failed (e.g. "Siri and Dictation are disabled").
    error: Option<String>,
}

/// Starts listening in `language` (BCP 47, e.g. `fr-CH`), expecting `hints` (commands, names); false when it can't.
#[tauri::command]
pub fn voice_start(app: AppHandle, language: String, hints: Vec<String>) -> bool {
    let started = imp::start(app, &language, &hints);
    eprintln!("voice: listening in {language}: {started}");
    started
}

/// Stops listening; the final words follow as an event.
#[tauri::command]
pub fn voice_stop() {
    imp::stop()
}

/// Stops listening without words.
#[tauri::command]
pub fn voice_cancel() {
    imp::cancel()
}

/// Asks for the microphone and speech recognition; `true` once both are granted.
#[tauri::command]
pub async fn voice_permission() -> bool {
    let granted = imp::permission().await;
    eprintln!("voice: microphone and speech allowed: {granted}");
    granted
}

#[cfg(target_os = "macos")]
mod imp {
    use super::Heard;
    use std::ffi::{CStr, CString, c_char, c_void};
    use std::sync::OnceLock;
    use tauri::{AppHandle, Emitter};

    unsafe extern "C" {
        fn lithium_voice_request(context: *mut c_void, done: extern "C" fn(*mut c_void, bool));
        fn lithium_voice_start(
            language: *const c_char,
            hints: *const c_char,
            heard: extern "C" fn(*const c_char, bool, *const c_char),
        ) -> bool;
        fn lithium_voice_stop();
        fn lithium_voice_cancel();
    }

    /// Where heard words go (the app, set at the first start).
    static APP: OnceLock<AppHandle> = OnceLock::new();

    extern "C" fn heard(text: *const c_char, done: bool, error: *const c_char) {
        // SAFETY: NUL-terminated strings from Objective-C (or a null `error`), valid during this call.
        let read = |s: *const c_char| unsafe { CStr::from_ptr(s) }.to_string_lossy().into_owned();
        let text = read(text);
        let error = (!error.is_null()).then(|| read(error));
        if let Some(error) = &error {
            eprintln!("voice: recognition failed: {error}");
        }
        if let Some(app) = APP.get() {
            let _ = app.emit("voice-heard", Heard { text, done, error });
        }
    }

    pub fn start(app: AppHandle, language: &str, hints: &[String]) -> bool {
        let _ = APP.set(app);
        let c = |s: &str| CString::new(s.replace('\0', "")).unwrap_or_default();
        let (language, hints) = (c(language), c(&hints.join("\n")));
        // SAFETY: valid C strings, copied before returning; `heard` lives for the program.
        unsafe { lithium_voice_start(language.as_ptr(), hints.as_ptr(), heard) }
    }

    pub fn stop() {
        // SAFETY: no arguments; safe whether or not listening.
        unsafe { lithium_voice_stop() }
    }

    pub fn cancel() {
        // SAFETY: as `stop`.
        unsafe { lithium_voice_cancel() }
    }

    pub async fn permission() -> bool {
        extern "C" fn done(context: *mut c_void, granted: bool) {
            // SAFETY: `context` is the sender boxed below, taken back exactly once.
            let sender =
                unsafe { Box::from_raw(context as *mut tokio::sync::oneshot::Sender<bool>) };
            let _ = sender.send(granted);
        }
        let (sender, answer) = tokio::sync::oneshot::channel();
        // SAFETY: `done` is called exactly once with this context.
        unsafe { lithium_voice_request(Box::into_raw(Box::new(sender)) as *mut c_void, done) };
        answer.await.unwrap_or(false)
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    use tauri::AppHandle;
    pub fn start(_app: AppHandle, _language: &str, _hints: &[String]) -> bool {
        false
    }
    pub fn stop() {}
    pub fn cancel() {}
    pub async fn permission() -> bool {
        false
    }
}

/// The voice key held from any app (`Alt+Space`), or none: emits `voice-key` (true pressed, false released).
#[tauri::command]
pub fn voice_shortcut(app: AppHandle, shortcut: Option<String>) -> Result<(), String> {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;
    let shortcuts = app.global_shortcut();
    shortcuts.unregister_all().map_err(|e| e.to_string())?;
    if let Some(shortcut) = shortcut {
        shortcuts
            .register(shortcut.as_str())
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// The small window showing what's heard while Lithium is behind other apps: shown or hidden.
#[tauri::command]
pub fn voice_pill(app: AppHandle, show: bool) -> Result<(), String> {
    let window = match app.get_webview_window("voice") {
        Some(window) => window,
        None if show => WebviewWindowBuilder::new(&app, "voice", WebviewUrl::App("voice".into()))
            .title("Lithium voice")
            .inner_size(460.0, 64.0)
            .decorations(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false)
            .visible_on_all_workspaces(true)
            .center()
            .build()
            .map_err(|e| e.to_string())?,
        None => return Ok(()),
    };
    if show {
        if let Ok(Some(monitor)) = window.current_monitor() {
            let width = monitor.size().width as f64 / monitor.scale_factor();
            let _ = window.set_position(tauri::LogicalPosition::new((width - 460.0) / 2.0, 48.0));
        }
        window.show().map_err(|e| e.to_string())
    } else {
        window.hide().map_err(|e| e.to_string())
    }
}
