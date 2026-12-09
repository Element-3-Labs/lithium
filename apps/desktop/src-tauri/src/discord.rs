//! Discord's "Listening to": the music playing here as the person's Discord status (Rich Presence
//! over Discord's local socket). The web UI decides when (the setting, music only, playing) and
//! sends `discord_update` or `discord_clear`. Inert unless built with `LITHIUM_DISCORD_APP_ID`.

use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use discord_rich_presence::activity::{
    Activity, ActivityType, Assets, Button, StatusDisplayType, Timestamps,
};
use discord_rich_presence::{DiscordIpc, DiscordIpcClient};

/// The Discord application's id (public, not a secret), given at build time.
const APP_ID: Option<&str> = option_env!("LITHIUM_DISCORD_APP_ID");
/// The art asset uploaded to the Discord application, shown when there's no public cover.
const ASSET: &str = "lithium";
const WEBSITE: &str = "https://lithium.stream";
/// Discord refuses longer texts.
const MAX_TEXT: usize = 128;

fn app_id() -> Option<&'static str> {
    APP_ID.map(str::trim).filter(|id| !id.is_empty())
}

/// What plays: seconds for `duration` (0: unknown) and `position`; `cover` only when public.
#[derive(serde::Deserialize)]
pub struct Update {
    title: String,
    artist: String,
    album: Option<String>,
    duration: f64,
    position: f64,
    paused: bool,
    cover: Option<String>,
}

/// The connection to Discord (none until something is shown), and the last request applied.
struct Link {
    client: Option<DiscordIpcClient>,
    applied: u64,
}

static LINK: Mutex<Link> = Mutex::new(Link {
    client: None,
    applied: 0,
});
/// Requests in the order they came: one that runs after a later one is dropped.
static ASKED: AtomicU64 = AtomicU64::new(0);

/// Whether this build can talk to Discord (the setting shows only then).
#[tauri::command]
pub fn discord_available() -> bool {
    app_id().is_some()
}

/// Shows `update` as the Discord status (paused: clears it).
#[tauri::command]
pub fn discord_update(update: Update) {
    send(Some(update))
}

/// Clears the Discord status.
#[tauri::command]
pub fn discord_clear() {
    send(None)
}

/// At quit: clears the status, unless Discord is busy answering (closing the socket clears it too).
pub fn clear_on_exit() {
    if let (Some(id), Ok(mut link)) = (app_id(), LINK.try_lock()) {
        let seq = ASKED.fetch_add(1, Ordering::SeqCst) + 1;
        apply(&mut link, id, seq, None);
    }
}

/// Discord's socket blocks: off the main thread.
fn send(update: Option<Update>) {
    let Some(id) = app_id() else { return };
    let seq = ASKED.fetch_add(1, Ordering::SeqCst) + 1;
    tauri::async_runtime::spawn_blocking(move || {
        if let Ok(mut link) = LINK.lock() {
            apply(&mut link, id, seq, update.as_ref());
        }
    });
}

fn apply(link: &mut Link, id: &str, seq: u64, update: Option<&Update>) {
    if seq <= link.applied {
        return;
    }
    link.applied = seq;
    let wanted = update.filter(|u| !u.paused);
    // A connection Discord closed (it restarted) fails once: then a fresh one.
    for _ in 0..2 {
        if link.client.is_none() {
            // Not connected: nothing is shown, nothing to clear.
            if wanted.is_none() {
                return;
            }
            let mut client = DiscordIpcClient::new(id);
            // Discord isn't running: quietly, the next update tries again.
            if client.connect().is_err() {
                return;
            }
            link.client = Some(client);
        }
        let Some(client) = link.client.as_mut() else {
            return;
        };
        let sent = match wanted {
            Some(update) => client.set_activity(activity(update, now_ms())),
            None => client.clear_activity(),
        }
        // Discord answers each request: read it, so answers don't pile up in the socket.
        .and_then(|()| client.recv().map(drop));
        if sent.is_ok() {
            return;
        }
        let _ = client.close();
        link.client = None;
    }
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

/// At most `MAX_TEXT` characters.
fn fit(text: &str) -> String {
    if text.chars().count() <= MAX_TEXT {
        return text.to_string();
    }
    let mut cut: String = text.chars().take(MAX_TEXT - 1).collect();
    cut.push('…');
    cut
}

/// The status for `update` at `now` (Unix ms): "Listening to" the title, by the artist, the album
/// on the image, and the elapsed and total time.
fn activity(update: &Update, now: i64) -> Activity<'static> {
    let start = now - (update.position.max(0.0) * 1000.0) as i64;
    let mut times = Timestamps::new().start(start);
    if update.duration > 0.0 {
        times = times.end(start + (update.duration * 1000.0) as i64);
    }
    let image = match &update.cover {
        Some(url) if url.starts_with("https://") => url.clone(),
        _ => ASSET.to_string(),
    };
    let mut assets = Assets::new().large_image(image);
    if let Some(album) = update.album.as_deref().filter(|a| !a.is_empty()) {
        assets = assets.large_text(fit(album));
    }
    let mut status = Activity::new()
        .activity_type(ActivityType::Listening)
        .status_display_type(StatusDisplayType::Details)
        .details(fit(&update.title))
        .timestamps(times)
        .assets(assets)
        .buttons(vec![Button::new("Lithium", WEBSITE)]);
    if !update.artist.is_empty() {
        status = status.state(fit(&format!("by {}", update.artist)));
    }
    status
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn song(cover: Option<&str>) -> Update {
        Update {
            title: "Teardrop".into(),
            artist: "Massive Attack".into(),
            album: Some("Mezzanine".into()),
            duration: 330.0,
            position: 30.0,
            paused: false,
            cover: cover.map(Into::into),
        }
    }

    fn json_of(update: &Update) -> Value {
        serde_json::to_value(activity(update, 1_000_000)).unwrap()
    }

    #[test]
    fn a_song_is_listening_to_its_title_by_its_artist() {
        let status = json_of(&song(None));
        assert_eq!(status["type"], 2);
        assert_eq!(status["details"], "Teardrop");
        assert_eq!(status["state"], "by Massive Attack");
        assert_eq!(status["assets"]["large_text"], "Mezzanine");
        assert_eq!(
            status["timestamps"],
            json!({ "start": 970_000, "end": 1_300_000 })
        );
        assert_eq!(
            status["buttons"],
            json!([{ "label": "Lithium", "url": "https://lithium.stream" }])
        );
    }

    #[test]
    fn only_a_public_https_cover_is_shown() {
        assert_eq!(json_of(&song(None))["assets"]["large_image"], "lithium");
        assert_eq!(
            json_of(&song(Some("http://192.168.1.2/a.jpg")))["assets"]["large_image"],
            "lithium"
        );
        assert_eq!(
            json_of(&song(Some("https://example.com/a.jpg")))["assets"]["large_image"],
            "https://example.com/a.jpg"
        );
    }

    #[test]
    fn no_duration_no_end_and_long_titles_are_cut() {
        let mut update = song(None);
        update.duration = 0.0;
        update.artist = String::new();
        update.title = "a".repeat(200);
        let status = json_of(&update);
        assert_eq!(status["timestamps"], json!({ "start": 970_000 }));
        assert!(status.get("state").is_none());
        assert_eq!(
            status["details"].as_str().unwrap().chars().count(),
            MAX_TEXT
        );
    }
}
