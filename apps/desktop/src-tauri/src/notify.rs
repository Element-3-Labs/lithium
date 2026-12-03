//! System notifications from the web UI: on macOS through UNUserNotificationCenter (the API macOS
//! 26 shows, see `macos/notify.m`), elsewhere through the notification plugin.

/// Shows a notification; `tag` replaces the one shown with the same tag.
#[tauri::command]
pub fn notify(
    app: tauri::AppHandle,
    title: String,
    body: Option<String>,
    tag: Option<String>,
) -> Result<(), String> {
    imp::notify(&app, &title, body.as_deref(), tag.as_deref())
}

/// Asks the system for the permission; `true` once granted.
#[tauri::command]
pub async fn notification_permission(app: tauri::AppHandle) -> bool {
    imp::permission(&app).await
}

#[cfg(target_os = "macos")]
mod imp {
    use std::ffi::{CString, c_void};

    unsafe extern "C" {
        fn lithium_notify(title: *const i8, body: *const i8, tag: *const i8) -> bool;
        fn lithium_notify_request(context: *mut c_void, done: extern "C" fn(*mut c_void, bool));
    }

    /// Text for C: without the NUL bytes it can't carry.
    fn c(text: &str) -> CString {
        CString::new(text.replace('\0', "")).expect("no NUL left")
    }

    pub fn notify(
        _app: &tauri::AppHandle,
        title: &str,
        body: Option<&str>,
        tag: Option<&str>,
    ) -> Result<(), String> {
        let (title, body, tag) = (c(title), body.map(c), tag.map(c));
        let ptr = |s: &Option<CString>| s.as_ref().map_or(std::ptr::null(), |s| s.as_ptr());
        // SAFETY: valid NUL-terminated strings (or null for the optional ones), copied before returning.
        let shown = unsafe { lithium_notify(title.as_ptr(), ptr(&body), ptr(&tag)) };
        if shown {
            Ok(())
        } else {
            Err("notifications need the app bundle".into())
        }
    }

    pub async fn permission(_app: &tauri::AppHandle) -> bool {
        extern "C" fn done(context: *mut c_void, granted: bool) {
            // SAFETY: `context` is the sender boxed below, taken back exactly once.
            let sender =
                unsafe { Box::from_raw(context as *mut tokio::sync::oneshot::Sender<bool>) };
            let _ = sender.send(granted);
        }
        let (sender, answer) = tokio::sync::oneshot::channel();
        // SAFETY: `done` is called exactly once with this context (also outside a bundle).
        unsafe { lithium_notify_request(Box::into_raw(Box::new(sender)) as *mut c_void, done) };
        answer.await.unwrap_or(false)
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    use tauri_plugin_notification::{NotificationExt, PermissionState};

    pub fn notify(
        app: &tauri::AppHandle,
        title: &str,
        body: Option<&str>,
        _tag: Option<&str>,
    ) -> Result<(), String> {
        let mut builder = app.notification().builder().title(title);
        if let Some(body) = body {
            builder = builder.body(body);
        }
        builder.show().map_err(|e| e.to_string())
    }

    pub async fn permission(app: &tauri::AppHandle) -> bool {
        matches!(
            app.notification().request_permission(),
            Ok(PermissionState::Granted)
        )
    }
}
