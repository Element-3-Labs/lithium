//! Updates: the app checks its own feed (`server-app.json` of the latest release, signed with
//! Lithium's update key) at launch, every hour, and when the person asks ("Check for updates"). Automatic: the update downloads in the
//! background, then installs once nothing plays or converts: the server stops gracefully, the
//! app is replaced and relaunched, and it starts the server again. Otherwise the window and the
//! tray offer "Install and restart". An admin's "Update server" on About asks through the server
//! (`update_requested`, read every minute): the app then installs at once, automatic mode or not.
//! `LITHIUM_UPDATE_FEED` points a dev build at a test feed.

use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::server::{Busy, Server};

const EVERY: Duration = Duration::from_secs(60 * 60);
const IDLE_CHECK: Duration = Duration::from_secs(60);

#[derive(Default)]
pub struct Updates {
    ready: Mutex<Option<Ready>>,
    /// Wakes the background loop, so an update found on demand installs like one it found.
    wake: tokio::sync::Notify,
}

struct Ready {
    update: Update,
    /// Downloaded and verified (automatic mode); None: downloaded when installing.
    bytes: Option<Vec<u8>>,
}

impl Updates {
    /// The version waiting to be installed.
    pub fn ready(&self) -> Option<String> {
        let ready = self.ready.lock().unwrap_or_else(|e| e.into_inner());
        ready.as_ref().map(|r| r.update.version.clone())
    }
}

/// Safe to restart the server: nothing plays and nothing converts. A server that doesn't answer
/// serves no one. Downloads don't count: torrents resume after the restart.
pub fn idle(busy: Option<Busy>) -> bool {
    busy.is_none_or(|b| b.streams == 0 && b.transcodes == 0)
}

/// The test feed of a dev build; None in a dev build without one: nothing to update it to.
fn feed() -> Result<Option<String>, String> {
    let feed = std::env::var("LITHIUM_UPDATE_FEED").ok();
    if cfg!(debug_assertions) && feed.is_none() {
        return Err("A development build doesn't update.".into());
    }
    Ok(feed)
}

pub fn spawn(app: AppHandle) {
    if feed().is_err() {
        return;
    }
    let asked = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            if let Err(e) = find(&app).await {
                eprintln!("update check failed: {e}");
            }
            if let Err(e) = install_when_idle(&app).await {
                eprintln!("update failed: {e}");
            }
            // An hour, or less when a check on demand found an update.
            let _ = tokio::time::timeout(EVERY, app.state::<Updates>().wake.notified()).await;
        }
    });
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(IDLE_CHECK).await;
            let requested = asked
                .state::<Server>()
                .busy()
                .await
                .is_some_and(|b| b.update_requested);
            if requested && let Err(e) = install_requested(&asked).await {
                eprintln!("requested update failed: {e}");
            }
        }
    });
}

/// The update an admin asked for from About: found, then installed now.
async fn install_requested(app: &AppHandle) -> Result<(), String> {
    if find(app).await?.is_none() {
        return Err("no update found".into());
    }
    // It may have downloaded for minutes: someone watching since then isn't cut (tried again shortly).
    match app.state::<Server>().busy().await {
        Some(busy) if !busy.update_requested => Ok(()),
        _ => install(app).await,
    }
}

/// "Check for updates": the newer version, now waiting to be installed, or None when the app is
/// up to date. With automatic updates on, it installs at the next quiet moment.
pub async fn check_now(app: &AppHandle) -> Result<Option<String>, String> {
    let found = find(app).await?;
    if found.is_some() {
        app.state::<Updates>().wake.notify_one();
    }
    Ok(found)
}

/// Looks for a newer release; a new one is downloaded (automatic mode) and kept as the waiting
/// update. Returns the waiting version, if any.
async fn find(app: &AppHandle) -> Result<Option<String>, String> {
    let updater = match feed()? {
        Some(feed) => app
            .updater_builder()
            .endpoints(vec![feed.parse().map_err(|e| format!("{e}"))?])
            .map_err(|e| e.to_string())?
            .build(),
        None => app.updater(),
    }
    .map_err(|e| e.to_string())?;
    let updates = app.state::<Updates>();
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Ok(updates.ready());
    };
    if updates.ready().as_deref() == Some(update.version.as_str()) {
        return Ok(Some(update.version));
    }
    let bytes = if crate::settings(app).auto_update {
        Some(
            update
                .download(|_, _| {}, || {})
                .await
                .map_err(|e| e.to_string())?,
        )
    } else {
        None
    };
    let version = update.version.clone();
    *updates.ready.lock().unwrap_or_else(|e| e.into_inner()) = Some(Ready { update, bytes });
    let _ = app.emit("update-ready", &version);
    crate::tray::refresh(app);
    Ok(Some(version))
}

/// Automatic mode: waits for a quiet moment, then installs the waiting update. The person can
/// still install from the window meanwhile.
async fn install_when_idle(app: &AppHandle) -> Result<(), String> {
    loop {
        if !crate::settings(app).auto_update || app.state::<Updates>().ready().is_none() {
            return Ok(());
        }
        if idle(app.state::<Server>().busy().await) {
            return install(app).await;
        }
        tokio::time::sleep(IDLE_CHECK).await;
    }
}

/// Stops the server, installs the waiting update and relaunches the app. If installing fails,
/// the server starts again on the version it had.
pub async fn install(app: &AppHandle) -> Result<(), String> {
    let ready = app
        .state::<Updates>()
        .ready
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
        .ok_or("No update is waiting.")?;
    let _ = app.emit("update-installing", ());
    let server = app.state::<Server>();
    server.stop(app).await?;
    let result = match ready.bytes {
        Some(bytes) => ready.update.install(bytes).map_err(|e| e.to_string()),
        None => ready
            .update
            .download_and_install(|_, _| {}, || {})
            .await
            .map_err(|e| e.to_string()),
    };
    if let Err(e) = result {
        let _ = app.emit("update-failed", &e);
        let _ = server.start(app).await;
        return Err(e);
    }
    // The restart exits the app: not the Quit path, which would stop and stay stopped.
    crate::QUITTING.store(true, std::sync::atomic::Ordering::SeqCst);
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn installs_only_when_nobody_watches_or_converts() {
        assert!(idle(None));
        let busy = |streams, transcodes| {
            Some(Busy {
                streams,
                transcodes,
                update_requested: false,
            })
        };
        assert!(idle(busy(0, 0)));
        assert!(!idle(busy(1, 0)));
        assert!(!idle(busy(0, 2)));
    }
}
