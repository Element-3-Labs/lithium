//! Updates: the page asks for a newer release (Lithium's `latest.json`, signed with its update
//! key) when it opens, every hour, and when the person asks ("Check for updates", in Settings or
//! the tray); it offers to install what it finds. Installing reports its progress
//! (`update-progress`, then `update-installing`) and restarts the app.
//! Nothing installs without the person choosing to.

use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::UpdaterExt;

#[derive(Clone, serde::Serialize)]
struct Progress {
    downloaded: u64,
    total: Option<u64>,
}

#[derive(Clone, serde::Serialize)]
pub struct Available {
    version: String,
    notes: Option<String>,
}

/// The newer release, or None when the app is up to date.
#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<Available>, String> {
    // Debug builds aren't released: no update applies to them.
    if cfg!(debug_assertions) {
        return Err("A development build doesn't update.".into());
    }
    let update = app
        .updater()
        .map_err(|e| e.to_string())?
        .check()
        .await
        .map_err(|e| e.to_string())?;
    Ok(update.map(|u| Available {
        version: u.version,
        notes: u.body,
    }))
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
    // The page shows a progress bar: at most one event per percent (per MB with no known size).
    let mut downloaded = 0u64;
    let mut last = None;
    let progress = app.clone();
    let installing = app.clone();
    update
        .download_and_install(
            move |chunk, total| {
                downloaded += chunk as u64;
                let step = total.map_or(downloaded >> 20, |t| downloaded * 100 / t.max(1));
                if last != Some(step) {
                    last = Some(step);
                    let _ = progress.emit("update-progress", Progress { downloaded, total });
                }
            },
            move || {
                let _ = installing.emit("update-installing", ());
            },
        )
        .await
        .map_err(|e| e.to_string())?;
    app.restart();
}
