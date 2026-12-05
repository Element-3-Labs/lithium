//! Updates: at start the app looks for a newer release (Lithium's `latest.json`, signed with
//! its update key) and tells the page, which offers to install it; installing restarts the app.
//! Nothing installs without the person choosing to.

use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::UpdaterExt;

#[derive(Clone, serde::Serialize)]
struct Available {
    version: String,
    notes: Option<String>,
}

/// Looks for an update in the background; an available one goes to the page as
/// `update-available`. Offline, or with no release yet: nothing happens.
pub fn check(app: &AppHandle) {
    // Debug builds aren't released: no update applies to them.
    if cfg!(debug_assertions) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let Ok(updater) = app.updater() else { return };
        match updater.check().await {
            Ok(Some(update)) => {
                let _ = app.emit(
                    "update-available",
                    Available {
                        version: update.version.clone(),
                        notes: update.body.clone(),
                    },
                );
            }
            Ok(None) => {}
            Err(e) => eprintln!("update check failed: {e}"),
        }
    });
}

/// Downloads the update, checks its signature, installs it and restarts the app.
#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    let update = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?
        .ok_or("Lithium is up to date")?;
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    app.restart();
}
