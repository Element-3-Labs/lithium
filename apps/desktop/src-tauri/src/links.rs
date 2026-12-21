//! Lithium links (`lithium://open?to=…`, from a page shared on lithium.stream): handed to the web UI,
//! which opens the page. A link that started the app waits until the web UI asks for it.

use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_deep_link::DeepLinkExt;

/// The link that launched the app, until the web UI takes it.
#[derive(Default)]
pub struct Launched(Mutex<Option<String>>);

pub fn install(app: &AppHandle) {
    app.manage(Launched::default());
    // Windows and Linux learn the scheme when the app runs (the installers also register it).
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    if let Err(error) = app.deep_link().register_all() {
        eprintln!("lithium:// links unavailable: {error}");
    }
    if let Ok(Some(urls)) = app.deep_link().get_current()
        && let Some(url) = urls.first()
        && let Ok(mut launched) = app.state::<Launched>().0.lock()
    {
        *launched = Some(url.to_string());
    }
    let handle = app.clone();
    app.deep_link().on_open_url(move |event| {
        if let Some(url) = event.urls().first() {
            crate::tray::open_main(&handle);
            let _ = handle.emit_to("main", "open-link", url.to_string());
        }
    });
}

/// The link that launched the app, once.
#[tauri::command]
pub fn launch_link(state: tauri::State<'_, Launched>) -> Option<String> {
    state.0.lock().ok().and_then(|mut launched| launched.take())
}
