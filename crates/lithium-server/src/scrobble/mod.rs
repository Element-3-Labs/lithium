//! Sends what people play to the listening histories they linked (ListenBrainz, Last.fm), and
//! brings their past plays in. Finished plays and loves wait in `scrobble_queue` until a
//! service takes them; "now playing" goes at once and is never retried. Plays written by
//! imports (Plex, device sync, past plays) don't come through here, so they're never sent.

pub mod lastfm;
pub mod listenbrainz;

use std::collections::HashMap;
use std::time::Duration;

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use tracing::{debug, warn};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{CurrentUser, NOW};
use crate::connections::matching::normal;

/// Wakes the sender when something was queued (it also looks every minute).
static WAKE: tokio::sync::Notify = tokio::sync::Notify::const_new();

/// Sends that failed this many times are dropped.
const MAX_TRIES: i64 = 20;

/// A listening history a person can link.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum Service {
    Listenbrainz,
    Lastfm,
}

impl Service {
    pub fn key(self) -> &'static str {
        match self {
            Service::Listenbrainz => "listenbrainz",
            Service::Lastfm => "lastfm",
        }
    }

    pub fn parse(key: &str) -> Option<Self> {
        match key {
            "listenbrainz" => Some(Service::Listenbrainz),
            "lastfm" => Some(Service::Lastfm),
            _ => None,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Service::Listenbrainz => "ListenBrainz",
            Service::Lastfm => "Last.fm",
        }
    }
}

/// A track as the services want it.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Track {
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub mbid: Option<String>,
    pub duration: Option<f64>,
}

/// A listen in a service's history.
#[derive(Debug, Clone, PartialEq)]
pub struct Listen {
    /// Unix time.
    pub at: i64,
    pub artist: String,
    pub title: String,
    pub mbid: Option<String>,
}

/// Track `id` with its album and artist; none when it isn't a track (or has no artist).
async fn track(state: &AppState, id: i64) -> sqlx::Result<Option<Track>> {
    sqlx::query_as(
        "SELECT i.title, ar.title AS artist, al.title AS album,
            json_extract(i.external_ids, '$.musicbrainz') AS mbid,
            CAST(json_extract(f.probe, '$.duration') AS REAL) AS duration
         FROM items i
         JOIN items al ON al.id = i.parent_id
         JOIN items ar ON ar.id = al.parent_id
         LEFT JOIN media_files f ON f.id = (SELECT max(m.id) FROM media_files m WHERE m.item_id = i.id)
         WHERE i.id = ? AND i.kind = 'track'",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await
}

/// The person's linked and enabled services, their account name and their opened secret.
async fn links(state: &AppState, user_id: i64) -> Result<Vec<(Service, String, String)>> {
    let rows: Vec<(String, String, String)> = sqlx::query_as(
        "SELECT kind, name, secret FROM user_scrobblers WHERE user_id = ? AND enabled = 1",
    )
    .bind(user_id)
    .fetch_all(&state.db)
    .await?;
    Ok(rows
        .into_iter()
        .filter_map(|(kind, name, secret)| {
            let secret = state.shares.secrets.open(&secret).ok()?;
            Some((Service::parse(&kind)?, name, secret))
        })
        .collect())
}

/// One linked service's secret (opened).
async fn secret(state: &AppState, user_id: i64, service: Service) -> Result<Option<String>> {
    let sealed: Option<String> =
        sqlx::query_scalar("SELECT secret FROM user_scrobblers WHERE user_id = ? AND kind = ?")
            .bind(user_id)
            .bind(service.key())
            .fetch_optional(&state.db)
            .await?;
    sealed
        .map(|s| state.shares.secrets.open(&s).map_err(anyhow::Error::from))
        .transpose()
        .context("the saved key can't be read; link the service again")
}

/// Queues play `play_id` of `item_id` (finished; at `played_at`, now when none) for each of
/// the person's services. A play is queued once per service, however often it's reported.
pub(crate) async fn played(
    state: &AppState,
    user_id: i64,
    item_id: i64,
    play_id: i64,
    played_at: Option<&str>,
) -> sqlx::Result<()> {
    let queued = sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT OR IGNORE INTO scrobble_queue (user_id, kind, action, item_id, play_id, played_at, due_at)
         SELECT s.user_id, s.kind, 'scrobble', i.id, ?3, coalesce(?4, {NOW}), {NOW}
         FROM user_scrobblers s JOIN items i ON i.id = ?2 AND i.kind = 'track'
         WHERE s.user_id = ?1 AND s.enabled = 1"
    )))
    .bind(user_id)
    .bind(item_id)
    .bind(play_id)
    .bind(played_at)
    .execute(&state.db)
    .await?
    .rows_affected();
    if queued > 0 {
        WAKE.notify_one();
    }
    Ok(())
}

/// Queues loving (`on`) or unloving the tracks among `items`, for Last.fm (ListenBrainz
/// has no loves here).
pub(crate) async fn loved(
    state: &AppState,
    user_id: i64,
    items: &[i64],
    on: bool,
) -> sqlx::Result<()> {
    let action = if on { "love" } else { "unlove" };
    let mut queued = 0;
    for item in items {
        queued += sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT INTO scrobble_queue (user_id, kind, action, item_id, played_at, due_at)
             SELECT s.user_id, s.kind, ?3, i.id, {NOW}, {NOW}
             FROM user_scrobblers s JOIN items i ON i.id = ?2 AND i.kind = 'track'
             WHERE s.user_id = ?1 AND s.enabled = 1 AND s.kind = 'lastfm'"
        )))
        .bind(user_id)
        .bind(item)
        .bind(action)
        .execute(&state.db)
        .await?
        .rows_affected();
    }
    if queued > 0 {
        WAKE.notify_one();
    }
    Ok(())
}

/// Tells the person's services that `item_id` started playing, in the background; a
/// service that doesn't answer is not asked again.
pub(crate) fn now_playing(state: &AppState, user_id: i64, item_id: i64) {
    let state = state.clone();
    tokio::spawn(async move {
        let links = match links(&state, user_id).await {
            Ok(links) if !links.is_empty() => links,
            _ => return,
        };
        let Ok(Some(track)) = track(&state, item_id).await else {
            return;
        };
        for (service, _, secret) in links {
            let sent = match service {
                Service::Listenbrainz => {
                    listenbrainz::submit(&state.metadata.http, &secret, &track, None).await
                }
                Service::Lastfm => match lastfm::keys(&state.db).await {
                    Ok(Some(keys)) => {
                        lastfm::now_playing(&state.metadata.http, &keys, &secret, &track).await
                    }
                    _ => Ok(()),
                },
            };
            if let Err(e) = sent {
                debug!(
                    service = service.key(),
                    error = format!("{e:#}"),
                    "now playing not sent"
                );
            }
        }
    });
}

/// Starts the sender: what's due now, then whenever something is queued or every minute.
pub fn spawn(state: AppState) {
    tokio::spawn(async move {
        // An import the server stopped in the middle of isn't running anymore.
        let _ = sqlx::query("UPDATE user_scrobblers SET importing = 0 WHERE importing = 1")
            .execute(&state.db)
            .await;
        loop {
            if let Err(e) = send_due(&state).await {
                warn!(error = format!("{e:#}"), "scrobbles not sent");
            }
            tokio::select! {
                _ = WAKE.notified() => {}
                _ = tokio::time::sleep(Duration::from_secs(60)) => {}
            }
        }
    });
}

/// Sends what's due in the queue. A failed send waits longer each time (up to 6 hours) and
/// is dropped after [`MAX_TRIES`]; the service shows its last error meanwhile.
pub async fn send_due(state: &AppState) -> Result<()> {
    type Row = (i64, i64, String, String, i64, i64, i64);
    let rows: Vec<Row> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT q.id, q.user_id, q.kind, q.action, q.item_id,
            CAST(strftime('%s', q.played_at) AS INTEGER), q.tries
         FROM scrobble_queue q
         JOIN user_scrobblers s ON s.user_id = q.user_id AND s.kind = q.kind AND s.enabled = 1
         WHERE q.due_at <= {NOW} ORDER BY q.id LIMIT 200"
    )))
    .fetch_all(&state.db)
    .await?;
    for (id, user_id, kind, action, item_id, at, tries) in rows {
        let Some(service) = Service::parse(&kind) else {
            continue;
        };
        let sent = match track(state, item_id).await? {
            Some(track) => send(state, user_id, service, &action, &track, at).await,
            // The track left the library: nothing to send.
            None => Ok(()),
        };
        match sent {
            Ok(()) => {
                sqlx::query("DELETE FROM scrobble_queue WHERE id = ?")
                    .bind(id)
                    .execute(&state.db)
                    .await?;
                sqlx::query(sqlx::AssertSqlSafe(format!(
                    "UPDATE user_scrobblers SET last_ok_at = {NOW}, last_error = NULL
                     WHERE user_id = ? AND kind = ?"
                )))
                .bind(user_id)
                .bind(&kind)
                .execute(&state.db)
                .await?;
            }
            Err(e) => {
                let error = format!("{e:#}");
                debug!(service = kind, error, "scrobble not sent");
                if tries + 1 >= MAX_TRIES {
                    sqlx::query("DELETE FROM scrobble_queue WHERE id = ?")
                        .bind(id)
                        .execute(&state.db)
                        .await?;
                } else {
                    let minutes = 1i64 << tries.min(9);
                    sqlx::query(
                        "UPDATE scrobble_queue SET tries = tries + 1,
                         due_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?) WHERE id = ?",
                    )
                    .bind(format!("+{} minutes", minutes.min(360)))
                    .bind(id)
                    .execute(&state.db)
                    .await?;
                }
                sqlx::query(
                    "UPDATE user_scrobblers SET last_error = ? WHERE user_id = ? AND kind = ?",
                )
                .bind(error)
                .bind(user_id)
                .bind(&kind)
                .execute(&state.db)
                .await?;
            }
        }
    }
    Ok(())
}

async fn send(
    state: &AppState,
    user_id: i64,
    service: Service,
    action: &str,
    track: &Track,
    at: i64,
) -> Result<()> {
    let secret = secret(state, user_id, service)
        .await?
        .context("not linked")?;
    let http = &state.metadata.http;
    match service {
        Service::Listenbrainz => listenbrainz::submit(http, &secret, track, Some(at)).await,
        Service::Lastfm => {
            let keys = lastfm::keys(&state.db)
                .await?
                .context("Last.fm needs an API key (server settings → Posters and info)")?;
            match action {
                "love" => lastfm::love(http, &keys, &secret, track, true).await,
                "unlove" => lastfm::love(http, &keys, &secret, track, false).await,
                _ => lastfm::scrobble(http, &keys, &secret, track, at).await,
            }
        }
    }
}

// ---- past plays ----

/// The person's tracks, to find listens in: by MusicBrainz id, then by artist and title.
struct Library {
    by_mbid: HashMap<String, (i64, f64)>,
    by_name: HashMap<(String, String), (i64, f64)>,
}

impl Library {
    async fn load(state: &AppState, user: &CurrentUser) -> Result<Self> {
        let songs: Vec<crate::subsonic::browse::SongRow> = sqlx::query_as(sqlx::AssertSqlSafe(
            crate::subsonic::browse::song_sql(user, ""),
        ))
        .fetch_all(&state.db)
        .await?;
        let mut library = Library {
            by_mbid: HashMap::new(),
            by_name: HashMap::new(),
        };
        for song in songs {
            let found = (song.id, song.duration.unwrap_or(0.0));
            if let Some(mbid) = song.musicbrainz.filter(|m| !m.is_empty()) {
                library.by_mbid.entry(mbid).or_insert(found);
            }
            if let Some(artist) = &song.artist {
                library
                    .by_name
                    .entry((normal(artist), normal(&song.title)))
                    .or_insert(found);
            }
        }
        Ok(library)
    }

    fn find(&self, listen: &Listen) -> Option<(i64, f64)> {
        listen
            .mbid
            .as_ref()
            .and_then(|m| self.by_mbid.get(m))
            .or_else(|| {
                self.by_name
                    .get(&(normal(&listen.artist), normal(&listen.title)))
            })
            .copied()
    }
}

/// What an import did.
#[derive(Debug, Default, Clone, Copy, PartialEq)]
pub struct Imported {
    pub added: i64,
    pub missing: i64,
}

/// Imports the person's past listens from `service` (and Last.fm's loved tracks into their
/// Favorites), recording the outcome on their link. The caller marked the link importing.
pub async fn import(state: &AppState, user: &CurrentUser, service: Service) -> Result<Imported> {
    let outcome = import_all(state, user, service).await;
    let (added, missing, error) = match &outcome {
        Ok(done) => (Some(done.added), Some(done.missing), None),
        Err(e) => (None, None, Some(format!("Import failed: {e:#}"))),
    };
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE user_scrobblers SET importing = 0, imported_at = {NOW},
            import_added = coalesce(?, import_added), import_missing = coalesce(?, import_missing),
            last_error = coalesce(?, last_error)
         WHERE user_id = ? AND kind = ?"
    )))
    .bind(added)
    .bind(missing)
    .bind(error)
    .bind(user.user.id)
    .bind(service.key())
    .execute(&state.db)
    .await?;
    outcome
}

async fn import_all(state: &AppState, user: &CurrentUser, service: Service) -> Result<Imported> {
    let user_id = user.user.id;
    let (name, secret): (String, String) =
        sqlx::query_as("SELECT name, secret FROM user_scrobblers WHERE user_id = ? AND kind = ?")
            .bind(user_id)
            .bind(service.key())
            .fetch_optional(&state.db)
            .await?
            .context("not linked")?;
    let secret = state
        .shares
        .secrets
        .open(&secret)
        .map_err(anyhow::Error::from)?;
    let library = Library::load(state, user).await?;
    let http = &state.metadata.http;
    let mut done = Imported::default();
    match service {
        Service::Listenbrainz => {
            let mut before = None;
            // shortcut: at most 1,000 pages (a million listens); a longer history stops there.
            for _ in 0..1000 {
                let page = listenbrainz::listens(http, &secret, &name, before).await?;
                let Some(oldest) = page.iter().map(|l| l.at).min() else {
                    break;
                };
                add_plays(state, user_id, service, &library, &page, &mut done).await?;
                before = Some(oldest);
            }
        }
        Service::Lastfm => {
            let keys = lastfm::keys(&state.db)
                .await?
                .context("Last.fm needs an API key (server settings → Posters and info)")?;
            let mut page = 1;
            loop {
                let (listens, pages) = lastfm::recent(http, &keys, &name, page).await?;
                add_plays(state, user_id, service, &library, &listens, &mut done).await?;
                page += 1;
                if page > pages.min(5000) {
                    break;
                }
            }
            let mut loved = Vec::new();
            let mut page = 1;
            loop {
                let (listens, pages) = lastfm::loved(http, &keys, &name, page).await?;
                loved.extend(
                    listens
                        .iter()
                        .filter_map(|l| library.find(l))
                        .map(|(id, _)| id),
                );
                page += 1;
                if page > pages.min(500) {
                    break;
                }
            }
            if !loved.is_empty() {
                let favorites =
                    crate::api::playlists::builtin_id(state, user_id, "favorites").await?;
                crate::api::playlists::append(state, favorites, user_id, loved.into_iter()).await?;
                crate::api::playlists::touch(state, favorites).await?;
            }
        }
    }
    Ok(done)
}

/// Adds the listens of one page found in the library and not imported before, as plays at
/// their time; counts the rest as missing.
async fn add_plays(
    state: &AppState,
    user_id: i64,
    service: Service,
    library: &Library,
    listens: &[Listen],
    done: &mut Imported,
) -> Result<()> {
    let mut tx = state.db.begin().await?;
    for listen in listens {
        let Some((item, duration)) = library.find(listen) else {
            done.missing += 1;
            continue;
        };
        let key = format!(
            "{}|{}|{}",
            listen.at,
            normal(&listen.artist),
            normal(&listen.title)
        );
        let new = sqlx::query(
            "INSERT OR IGNORE INTO scrobble_imports (user_id, kind, key) VALUES (?, ?, ?)",
        )
        .bind(user_id)
        .bind(service.key())
        .bind(key)
        .execute(&mut *tx)
        .await?
        .rows_affected();
        if new == 0 {
            continue;
        }
        let at = "strftime('%Y-%m-%dT%H:%M:%SZ', ?3, 'unixepoch')";
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT INTO plays (user_id, item_id, started_at, updated_at, last_position, duration, seconds)
             VALUES (?1, ?2, {at}, strftime('%Y-%m-%dT%H:%M:%SZ', ?3 + ?4, 'unixepoch'), ?4, ?4, ?4)"
        )))
        .bind(user_id)
        .bind(item)
        .bind(listen.at)
        .bind(duration)
        .execute(&mut *tx)
        .await?;
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT INTO user_item_state (user_id, item_id, position, duration, watched, play_count, last_played_at)
             VALUES (?1, ?2, 0, ?4, 1, 1, {at})
             ON CONFLICT (user_id, item_id) DO UPDATE SET watched = 1, play_count = play_count + 1,
                last_played_at = max(coalesce(last_played_at, ''), {at})"
        )))
        .bind(user_id)
        .bind(item)
        .bind(listen.at)
        .bind(duration)
        .execute(&mut *tx)
        .await?;
        done.added += 1;
    }
    tx.commit().await?;
    Ok(())
}
