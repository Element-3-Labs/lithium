//! Updates: the app checks its own feed (`server-app.json` of the latest release, signed with
//! Lithium's update key) at launch and every 6 hours. Automatic: the update downloads in the
//! background, then installs once nothing plays or converts: the server stops gracefully, the
//! app is replaced and relaunched, and it starts the server again. Otherwise the window and the
//! tray offer "Install and restart". `LITHIUM_UPDATE_FEED` points a dev build at a test feed.

use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::server::{Busy, Server};

const EVERY: Duration = Duration::from_secs(6 * 60 * 60);
const IDLE_CHECK: Duration = Duration::from_secs(60);

#[derive(Default)]
pub struct Updates {
    ready: Mutex<Option<Ready>>,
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

pub fn spawn(app: AppHandle) {
    let feed = std::env::var("LITHIUM_UPDATE_FEED").ok();
    // Debug builds aren't released: nothing to update them to, unless pointed at a test feed.
    if cfg!(debug_assertions) && feed.is_none() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        loop {
            if let Err(e) = check(&app, feed.as_deref()).await {
                eprintln!("update check failed: {e}");
            }
            tokio::time::sleep(EVERY).await;
        }
    });
}

async fn check(app: &AppHandle, feed: Option<&str>) -> Result<(), String> {
    let updater = match feed {
        Some(feed) => app
            .updater_builder()
            .endpoints(vec![feed.parse().map_err(|e| format!("{e}"))?])
            .map_err(|e| e.to_string())?
            .build(),
        None => app.updater(),
    }
    .map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Ok(());
    };
    let updates = app.state::<Updates>();
    if updates.ready().as_deref() == Some(update.version.as_str()) {
        return Ok(());
    }
    let auto = crate::settings(app).auto_update;
    let bytes = if auto {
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
    if !auto {
        return Ok(());
    }
    // Waits for a quiet moment; the person can still install from the window meanwhile.
    loop {
        if !crate::settings(app).auto_update {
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
        assert!(idle(Some(Busy {
            streams: 0,
            transcodes: 0
        })));
        assert!(!idle(Some(Busy {
            streams: 1,
            transcodes: 0
        })));
        assert!(!idle(Some(Busy {
            streams: 0,
            transcodes: 2
        })));
    }
}
