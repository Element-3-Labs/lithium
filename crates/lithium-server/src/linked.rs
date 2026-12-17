//! Linked servers: another Lithium server's movies, shows and music, copied into this server's libraries
//! and played from there (docs/architecture/federation.md, "Linked servers").
//!
//! Linking side: `sync` copies each linked server's catalog (polled every minute for a change,
//! in full every 6 hours); a linked file is a source of a title here, played as file id `-id`
//! through `start`. Sharing side: `admit` applies a link's limits to its plays.
//!
//! A link goes both ways: the server that pasted the code gives the other an account too
//! (`offer`), and each picks what that account sees (nothing until then).

pub mod copy;
pub mod music;

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use anyhow::{Context, anyhow};
use axum::body::{Body, Bytes};
use axum::http::{HeaderMap, Method, Request, StatusCode, header};
use axum::response::Response;
use futures_util::StreamExt;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::json;
use utoipa::ToSchema;

use crate::AppState;
use crate::api::edits::unless_locked;
use crate::api::items::MediaFile;
use crate::api::stream::PlaybackSession;
use crate::auth::{self, CurrentUser, NOW};
use crate::error::ApiError;
use crate::jobs::Control;
use crate::library::parse;
use crate::metadata::SETTING_TMDB_KEY;
use crate::metadata::storage::Source;
use crate::playback::decide::{Capabilities, PlaybackRequest};

/// The link protocol: both servers must speak the same.
pub const VERSION: i64 = 1;
/// How often each link is checked for a change.
const CHECK_EVERY: Duration = Duration::from_secs(60);
/// How often each link's catalog is copied again in full.
const FULL_EVERY: Duration = Duration::from_secs(6 * 3600);
/// Streams at once a linked server gets until an admin says otherwise.
pub const DEFAULT_STREAMS: i64 = 2;
/// Titles per catalog page.
pub const PAGE: i64 = 100;
/// Plays kept per link for its activity.
const RECENT_PLAYS: i64 = 20;
/// Posters asked of a linked server at a time.
const POSTERS_AT_ONCE: usize = 4;
/// Live poster counts at most this often.
const PROGRESS_EVERY: Duration = Duration::from_secs(1);
/// Items `i` (of library `l`) whose poster is on their linked server and not stored here yet.
/// Episodes wait to be shown: their pictures are many and seldom seen.
pub const MISSING_POSTER: &str = "i.link_poster = 1 AND i.link_remote_id IS NOT NULL
    AND i.poster IS NULL AND i.local_poster IS NULL AND i.kind != 'episode' AND l.artwork_storage != 'none'";
/// The largest answer read from a linked server (a catalog page).
const MAX_ANSWER: usize = 32 << 20;

/// A library a server shares with a linked one.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct SharedLibrary {
    pub id: i64,
    pub name: String,
    /// `movies`, `shows`, `other` or `music`.
    pub kind: String,
}

/// What a server shares with a linked one, and a stamp that changes when any of it does.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct Shared {
    pub server_name: String,
    /// Where apps reach it directly (`https://…`), if its admin set it.
    pub address: Option<String>,
    pub stamp: String,
    pub libraries: Vec<SharedLibrary>,
    pub link_version: i64,
    /// Whether the calling server may download the files it sees (older servers don't say: no).
    #[serde(default)]
    pub can_copy: bool,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct CatalogFile {
    pub id: i64,
    pub size: i64,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub hdr: bool,
    /// Seconds.
    pub length: Option<f64>,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct CatalogEpisode {
    /// Its item, and its season's (absent from servers before them).
    #[serde(default)]
    pub id: Option<i64>,
    #[serde(default)]
    pub season_id: Option<i64>,
    pub season: i64,
    pub episode: i64,
    pub title: String,
    #[serde(default)]
    pub overview: Option<String>,
    #[serde(default)]
    pub air_date: Option<String>,
    /// Whether its season has a poster there.
    #[serde(default)]
    pub season_poster: bool,
    pub files: Vec<CatalogFile>,
}

/// A movie, show or video a linked server shares: its info and files (a show's: its episodes').
/// Fields marked default are absent from older servers.
#[derive(Debug, Default, Serialize, Deserialize, ToSchema, sqlx::FromRow)]
pub struct CatalogTitle {
    pub id: i64,
    /// `movie`, `show` or `video`.
    pub kind: String,
    pub title: String,
    pub year: Option<i64>,
    pub overview: Option<String>,
    pub provider_id: Option<String>,
    #[sqlx(json)]
    pub external_ids: BTreeMap<String, String>,
    pub content_rating: Option<String>,
    pub min_age: Option<i64>,
    /// Its poster and backdrop at their provider: the title here shows them before (or without)
    /// its own match, when it has files here too.
    #[serde(default)]
    pub poster: Option<String>,
    #[serde(default)]
    pub backdrop: Option<String>,
    /// When its info last changed there: a title here only through the link copies it again.
    #[serde(default)]
    pub updated: Option<String>,
    #[serde(default)]
    #[sqlx(json)]
    pub genres: Vec<String>,
    #[serde(default)]
    pub tagline: Option<String>,
    /// Minutes.
    #[serde(default)]
    pub runtime: Option<i64>,
    #[serde(default)]
    #[sqlx(json)]
    pub studios: Vec<String>,
    #[serde(default)]
    #[sqlx(json)]
    pub scores: Vec<crate::metadata::details::Score>,
    #[serde(default)]
    pub air_date: Option<String>,
    #[serde(default)]
    pub trailer_key: Option<String>,
    /// Whether it has a poster / backdrop there, served at its image endpoint.
    #[serde(default)]
    pub has_poster: bool,
    #[serde(default)]
    pub has_backdrop: bool,
    /// Whether that server matched it itself, instead of taking its info from a linked one.
    #[serde(default = "yes")]
    pub matched: bool,
    #[sqlx(skip)]
    pub files: Vec<CatalogFile>,
    #[sqlx(skip)]
    pub episodes: Vec<CatalogEpisode>,
}

fn yes() -> bool {
    true
}

/// Image hosts of the metadata providers: the only artwork URLs taken from a linked server, which
/// this server then fetches (anything else could point it at its own network).
const ARTWORK_HOSTS: [&str; 3] = [
    "image.tmdb.org",
    "artworks.thetvdb.com",
    "static.tvmaze.com",
];

/// `url` when it's an https image of a known provider.
fn provider_image(url: Option<&str>) -> Option<&str> {
    let url = url?;
    let parsed = reqwest::Url::parse(url).ok()?;
    (parsed.scheme() == "https"
        && parsed.port().is_none()
        && parsed.username().is_empty()
        && parsed
            .host_str()
            .is_some_and(|h| ARTWORK_HOSTS.contains(&h)))
    .then_some(url)
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct CatalogPage {
    pub titles: Vec<CatalogTitle>,
    /// The `after` of the next page; null on the last.
    pub next: Option<i64>,
}

/// A call to a linked server that didn't give what was asked.
#[derive(Debug)]
pub enum CallError {
    /// It couldn't be reached.
    Unreachable(String),
    /// It answered with an error status (and its problem's detail).
    Refused(StatusCode, String),
}

/// Sends a request to the server `key` over iroh, with `token` when given.
pub async fn send(
    state: &AppState,
    key: &str,
    method: Method,
    path: &str,
    token: Option<&str>,
    body: Option<Vec<u8>>,
) -> Result<Bytes, CallError> {
    let unreachable = |e: String| CallError::Unreachable(e);
    let id = crate::remote::node_id(key).map_err(|e| unreachable(e.to_string()))?;
    let mut request = Request::builder().method(method).uri(path);
    if let Some(token) = token {
        request = request.header(header::AUTHORIZATION, format!("Bearer {token}"));
    }
    let request = match body {
        Some(body) => request
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body)),
        None => request.body(Body::empty()),
    }
    .map_err(|e| unreachable(e.to_string()))?;
    let response = state
        .remote
        .request(id, request)
        .await
        .map_err(|e| unreachable(format!("{e:#}")))?;
    let status = response.status();
    let bytes = axum::body::to_bytes(Body::new(response.into_body()), MAX_ANSWER)
        .await
        .map_err(|e| unreachable(e.to_string()))?;
    if status.is_success() {
        Ok(bytes)
    } else {
        let detail = serde_json::from_slice::<serde_json::Value>(&bytes)
            .ok()
            .and_then(|v| v["detail"].as_str().map(str::to_owned))
            .unwrap_or_default();
        Err(CallError::Refused(status, detail))
    }
}

pub async fn get<T: DeserializeOwned>(
    state: &AppState,
    link: &Link,
    path: &str,
) -> Result<T, CallError> {
    let bytes = send(
        state,
        &link.server_key,
        Method::GET,
        path,
        Some(&link.token),
        None,
    )
    .await?;
    serde_json::from_slice(&bytes)
        .map_err(|e| CallError::Unreachable(format!("unexpected answer: {e}")))
}

/// A link with its token opened.
#[derive(sqlx::FromRow)]
pub struct Link {
    pub id: i64,
    pub server_key: String,
    pub server_name: String,
    pub address: Option<String>,
    pub token: String,
    pub status: String,
    pub stamp: Option<String>,
    /// Whether that server holds its token for this one.
    pub returned: bool,
}

pub async fn link(state: &AppState, id: i64) -> Result<Option<Link>, ApiError> {
    let link: Option<Link> = sqlx::query_as(
        "SELECT id, server_key, server_name, address, token, status, stamp, returned FROM links WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    link.map(|mut link| {
        link.token = state
            .shares
            .secrets
            .open(&link.token)
            .map_err(|_| anyhow!("this link's token can't be read: link the server again"))?;
        Ok(link)
    })
    .transpose()
}

/// Item `id`'s `kind` image (`poster` or `backdrop`) from the linked server it takes its info
/// from, stored here per its library; `None` when that server has none or can't be reached
/// (asked again next time).
pub async fn artwork(state: &AppState, id: i64, kind: &str) -> Result<Option<Vec<u8>>, ApiError> {
    match fetch_artwork(state, id, kind).await {
        Ok(bytes) => Ok(bytes),
        Err(Ok(e)) => Err(e),
        Err(Err(e)) => {
            tracing::debug!(
                item = id,
                error = describe(&e),
                "linked artwork unavailable"
            );
            Ok(None)
        }
    }
}

/// `artwork`, with the linked server's failure told apart (`Err(Err)`).
async fn fetch_artwork(
    state: &AppState,
    id: i64,
    kind: &str,
) -> Result<Option<Vec<u8>>, Result<ApiError, CallError>> {
    let row: Option<(i64, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT link_id, link_remote_id FROM items
         WHERE id = ? AND link_{kind} = 1 AND link_id IS NOT NULL AND link_remote_id IS NOT NULL"
    )))
    .bind(id)
    .fetch_optional(&state.db)
    .await
    .map_err(|e| Ok(e.into()))?;
    let Some((link_id, remote)) = row else {
        return Ok(None);
    };
    let Some(link) = link(state, link_id)
        .await
        .map_err(Ok)?
        .filter(|l| l.status != "removed")
    else {
        return Ok(None);
    };
    let bytes = send(
        state,
        &link.server_key,
        Method::GET,
        &format!("/api/v1/items/{remote}/images/{kind}"),
        Some(&link.token),
        None,
    )
    .await
    .map_err(Err)?
    .to_vec();
    let stored = state
        .metadata
        .store_artwork(id, kind, Source::Bytes(bytes.clone()))
        .await
        .map_err(|e| Ok(e.into()))?;
    if let Some(path) = stored
        && kind == "poster"
    {
        state.metadata.set_palette(id, path).await;
    }
    Ok(Some(bytes))
}

/// Whether `user` is a linked server's asking for an image this server would itself ask of a
/// linked one: not passed on, or two servers could ask each other without end.
pub async fn passes_on(
    state: &AppState,
    user: i64,
    item: i64,
    kind: &str,
) -> Result<bool, ApiError> {
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT EXISTS (SELECT 1 FROM server_links WHERE user_id = ?)
            AND EXISTS (SELECT 1 FROM items WHERE id = ? AND link_{kind} = 1
                        AND {kind} IS NULL AND local_{kind} IS NULL)"
    )))
    .bind(user)
    .bind(item)
    .fetch_one(&state.db)
    .await?)
}

/// The job of copying from link `id`.
fn job(id: i64) -> String {
    format!("linked:{id}")
}

/// The links being copied from now (a JSON list, for queries).
pub fn copying(state: &AppState) -> String {
    let ids: Vec<i64> = state
        .jobs
        .list()
        .jobs
        .iter()
        .filter_map(|j| j.id.strip_prefix("linked:")?.parse().ok())
        .collect();
    json!(ids).to_string()
}

fn start_job(state: &AppState, link: &Link) {
    state.jobs.start(
        &job(link.id),
        &format!("Copying from {}", link.server_name),
        0,
        &[Control::Cancel, Control::Pause],
    );
}

/// One run of posters per link: another asked meanwhile starts after it, with what's missing then.
static FETCHING: LazyLock<Mutex<HashMap<i64, Arc<tokio::sync::Mutex<()>>>>> =
    LazyLock::new(Default::default);

/// Fetches link `id`'s missing posters in the background, and ends its job.
fn fetch_posters(state: &AppState, id: i64) {
    let state = state.clone();
    tokio::spawn(async move {
        let turn = FETCHING
            .lock()
            .expect("fetching lock")
            .entry(id)
            .or_default()
            .clone();
        let _turn = turn.lock().await;
        let outcome = match posters(&state, id).await {
            Ok(outcome) => outcome,
            Err(e) => {
                tracing::warn!(link = id, error = %e, "cannot fetch a linked server's posters");
                "failed"
            }
        };
        state.jobs.finish(&job(id), outcome);
    });
}

/// Fetches link `id`'s missing posters, a few at a time. Returns how it ended: `done`, or
/// `incomplete` when its server couldn't be reached (they resume once it's back).
async fn posters(state: &AppState, id: i64) -> Result<&'static str, ApiError> {
    let Some(link) = link(state, id).await?.filter(|l| l.status == "active") else {
        return Ok("incomplete");
    };
    let missing: Vec<(i64, i64, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT i.id, i.library_id, i.title FROM items i JOIN libraries l ON l.id = i.library_id
         WHERE i.link_id = ? AND {MISSING_POSTER} ORDER BY i.library_id, i.sort_title"
    )))
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    if missing.is_empty() {
        return Ok("done");
    }
    start_job(state, &link);
    let job = job(id);
    let mut left = missing.len() as i64;
    let mut by_library: BTreeMap<i64, i64> = BTreeMap::new();
    for (_, library, _) in &missing {
        *by_library.entry(*library).or_default() += 1;
    }
    let tell = |library: i64, remaining: i64| {
        state.events.publish(
            "linked.progress",
            json!({ "library_id": library, "remaining": remaining, "server": link.server_name }),
        );
    };
    state.jobs.step(&job, None, left);
    for (library, remaining) in &by_library {
        tell(*library, *remaining);
    }
    let mut told = Instant::now();
    let mut outcome = "done";
    let mut fetched = futures_util::stream::iter(missing)
        .map(|(item, library, title)| {
            let job = &job;
            async move {
                state.jobs.hold(job).await;
                if state.jobs.cancelled(job) {
                    return (library, title, Ok(None));
                }
                (library, title, fetch_artwork(state, item, "poster").await)
            }
        })
        .buffer_unordered(POSTERS_AT_ONCE);
    while let Some((library, title, result)) = fetched.next().await {
        if state.jobs.cancelled(&job) {
            break;
        }
        match result {
            Ok(_) => {}
            Err(Err(e @ CallError::Unreachable(_))) => {
                // The check that finds it back starts the posters again.
                unreachable(state, id, &describe(&e)).await?;
                outcome = "incomplete";
                break;
            }
            // One picture that can't be had or read doesn't stop the others.
            Err(Err(e)) => tracing::debug!(title, error = describe(&e), "no linked poster"),
            Err(Ok(e)) => tracing::warn!(title, error = %e, "cannot store a linked poster"),
        }
        left -= 1;
        state.jobs.step(&job, Some(title), left);
        let remaining = by_library.entry(library).or_default();
        *remaining -= 1;
        if told.elapsed() >= PROGRESS_EVERY || *remaining == 0 {
            told = Instant::now();
            tell(library, *remaining);
        }
    }
    drop(fetched);
    for library in by_library.keys() {
        tell(*library, 0);
        state
            .events
            .publish("metadata.updated", json!({ "library_id": library }));
    }
    Ok(outcome)
}

/// Checks every link every minute, copying a catalog that changed (all of them every 6 hours).
/// Posters a restart interrupted go on.
pub fn spawn(state: AppState) {
    copy::resume(state.clone());
    tokio::spawn(async move {
        let mut resumed = false;
        let mut full_at = Instant::now() + FULL_EVERY;
        loop {
            tokio::time::sleep(CHECK_EVERY).await;
            let full = Instant::now() >= full_at;
            if full {
                full_at = Instant::now() + FULL_EVERY;
            }
            let ids: Vec<i64> =
                sqlx::query_scalar("SELECT id FROM links WHERE status != 'removed'")
                    .fetch_all(&state.db)
                    .await
                    .unwrap_or_default();
            for id in ids {
                if let Err(e) = sync(&state, id, full).await {
                    tracing::warn!(link = id, error = %e, "cannot copy a linked server's catalog");
                }
                if !resumed {
                    fetch_posters(&state, id);
                }
            }
            resumed = true;
        }
    });
}

/// One copy at a time, so the minute's check and an admin's change don't interleave.
static SYNCING: LazyLock<tokio::sync::Mutex<()>> = LazyLock::new(Default::default);

/// Brings link `id` up to date: its status, its shared libraries, and (when they changed, or
/// `full`) the copy of the mapped ones.
pub async fn sync(state: &AppState, id: i64, full: bool) -> Result<(), ApiError> {
    let _one = SYNCING.lock().await;
    let Some(link) = link(state, id).await? else {
        return Ok(());
    };
    if link.status == "removed" {
        return Ok(());
    }
    let shared: Shared = match get(state, &link, "/api/v1/federation/shared?music=true").await {
        Ok(shared) => shared,
        Err(CallError::Refused(StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN, _)) => {
            // Unless it gave this server a new token meanwhile.
            let now = self::link(state, id).await?;
            if now.is_some_and(|now| now.token != link.token) {
                return Ok(());
            }
            return removed(state, id).await;
        }
        Err(e) => return unreachable(state, id, &describe(&e)).await,
    };
    if shared.link_version != VERSION {
        let newer = if shared.link_version > VERSION {
            "this server"
        } else {
            link.server_name.as_str()
        };
        return unreachable(
            state,
            id,
            &format!("{newer} needs to update Lithium to stay linked"),
        )
        .await;
    }
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE links SET status = 'active', error = NULL, server_name = ?, address = ?, can_copy = ?, checked_at = {NOW} WHERE id = ?"
    )))
    .bind(&shared.server_name)
    .bind(&shared.address)
    .bind(shared.can_copy)
    .bind(id)
    .execute(&state.db)
    .await?;
    if !link.returned {
        offer(state, &link).await?;
    }
    copy::reachable(state, id).await?;

    // Libraries no longer shared take their titles with them.
    let mut touched = items_of(state, "link_id = ?1 AND link_library_id IN (SELECT id FROM link_libraries WHERE link_id = ?1 AND target_library_id IS NULL)", id).await?;
    for library in &shared.libraries {
        sqlx::query(
            "INSERT INTO link_libraries (link_id, remote_id, name, kind) VALUES (?, ?, ?, ?)
             ON CONFLICT (link_id, remote_id) DO UPDATE SET name = excluded.name, kind = excluded.kind",
        )
        .bind(id)
        .bind(library.id)
        .bind(&library.name)
        .bind(&library.kind)
        .execute(&state.db)
        .await?;
    }
    let kept = serde_json::to_string(&shared.libraries.iter().map(|l| l.id).collect::<Vec<_>>())
        .map_err(anyhow::Error::from)?;
    let unshared: Vec<i64> = sqlx::query_scalar(
        "SELECT DISTINCT s.item_id FROM linked_sources s JOIN link_libraries ll ON ll.id = s.link_library_id
         WHERE ll.link_id = ? AND ll.remote_id NOT IN (SELECT value FROM json_each(?))",
    )
    .bind(id)
    .bind(&kept)
    .fetch_all(&state.db)
    .await?;
    touched.extend(unshared);
    sqlx::query("DELETE FROM link_libraries WHERE link_id = ? AND remote_id NOT IN (SELECT value FROM json_each(?))")
        .bind(id)
        .bind(&kept)
        .execute(&state.db)
        .await?;
    sqlx::query(
        "DELETE FROM linked_sources WHERE link_id = ? AND link_library_id IN
            (SELECT id FROM link_libraries WHERE target_library_id IS NULL)",
    )
    .bind(id)
    .execute(&state.db)
    .await?;

    let copy = full || link.stamp.as_deref() != Some(shared.stamp.as_str());
    if copy {
        let libraries: Vec<(i64, i64, i64)> = sqlx::query_as(
            "SELECT id, remote_id, target_library_id FROM link_libraries
             WHERE link_id = ? AND target_library_id IS NOT NULL",
        )
        .bind(id)
        .fetch_all(&state.db)
        .await?;
        if !libraries.is_empty() {
            start_job(state, &link);
        }
        for (link_library, remote, target) in libraries {
            match copy_library(state, &link, link_library, remote, target).await {
                Ok(items) => {
                    touched.extend(items);
                    state
                        .events
                        .publish("metadata.updated", json!({ "library_id": target }));
                }
                Err(Ok(e)) => {
                    state.jobs.finish(&job(id), "failed");
                    return Err(e);
                }
                Err(Err(e)) => {
                    state.jobs.finish(&job(id), "incomplete");
                    tidy(state, touched).await?;
                    return unreachable(state, id, &describe(&e)).await;
                }
            }
        }
        sqlx::query("UPDATE links SET stamp = ? WHERE id = ?")
            .bind(&shared.stamp)
            .bind(id)
            .execute(&state.db)
            .await?;
    }
    tidy(state, touched).await?;
    // Back after an outage: the posters it interrupted.
    if copy || link.status == "unreachable" {
        fetch_posters(state, id);
    }
    Ok(())
}

fn describe(e: &CallError) -> String {
    match e {
        CallError::Unreachable(e) => format!("not reachable: {e}"),
        CallError::Refused(status, detail) => format!("refused ({status}): {detail}"),
    }
}

async fn unreachable(state: &AppState, id: i64, error: &str) -> Result<(), ApiError> {
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE links SET status = 'unreachable', error = ?, checked_at = {NOW} WHERE id = ? AND status != 'removed'"
    )))
    .bind(error)
    .bind(id)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// The account here of the server `key`, named `name`: made, or renamed. It sees no library yet.
pub async fn account(
    conn: &mut sqlx::SqliteConnection,
    key: &str,
    name: &str,
) -> Result<i64, ApiError> {
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO users (username, display_name, kind, role, home_key, home_uid, home_name, created_at)
         VALUES ('link-' || ?2, ?1, 'remote', 'user', ?2, 'link', ?1, {NOW})
         ON CONFLICT (home_key, home_uid) WHERE kind = 'remote'
         DO UPDATE SET display_name = excluded.display_name, home_name = excluded.home_name
         RETURNING id"
    )))
    .bind(name)
    .bind(key)
    .fetch_one(conn)
    .await?)
}

/// Makes link `link` go both ways: gives its server an account here, which sees what an admin
/// picks (nothing until then). Asked again at each check until that server takes it: one from
/// before two-way links doesn't.
async fn offer(state: &AppState, link: &Link) -> Result<(), ApiError> {
    let mut tx = crate::db::begin_write(&state.db).await?;
    let user = account(&mut tx, &link.server_key, &link.server_name).await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT OR IGNORE INTO server_links (user_id, max_streams, created_at) VALUES (?, {DEFAULT_STREAMS}, {NOW})"
    )))
    .bind(user)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    let name = format!("{} (linked server)", link.server_name);
    let token = auth::create_session(&state.db, user, &name).await?;
    let answer = send(
        state,
        &link.server_key,
        Method::POST,
        "/api/v1/federation/back",
        Some(&link.token),
        Some(to_json(&json!({ "token": token }))?.into_bytes()),
    )
    .await;
    let hash = auth::token_hash(&token);
    match answer {
        Ok(_) => {
            sqlx::query("UPDATE links SET returned = 1 WHERE id = ?")
                .bind(link.id)
                .execute(&state.db)
                .await?;
            // Tokens of offers whose answer was lost.
            sqlx::query("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?")
                .bind(user)
                .bind(hash)
                .execute(&state.db)
                .await?;
        }
        Err(CallError::Refused(..)) => {
            sqlx::query("DELETE FROM sessions WHERE token_hash = ?")
                .bind(hash)
                .execute(&state.db)
                .await?;
        }
        // It may have taken it: the token stays good until another replaces it.
        Err(CallError::Unreachable(e)) => {
            tracing::debug!(link = link.id, error = e, "cannot offer the way back");
        }
    }
    Ok(())
}

/// Takes away the account here of link `id`'s server.
async fn close_account(state: &AppState, id: i64) -> Result<(), ApiError> {
    sqlx::query(
        "DELETE FROM users WHERE id IN (SELECT user_id FROM server_links)
            AND home_key = (SELECT server_key FROM links WHERE id = ?)",
    )
    .bind(id)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// Ends link `id`, both ways: its server is told (when reachable), its titles and its account go.
pub async fn end(state: &AppState, link: Link) -> Result<(), ApiError> {
    if link.status != "removed" {
        let _ = send(
            state,
            &link.server_key,
            Method::DELETE,
            "/api/v1/federation/unlink",
            Some(&link.token),
            None,
        )
        .await;
    }
    forget(state, link.id).await?;
    close_account(state, link.id).await?;
    sqlx::query("DELETE FROM links WHERE id = ?")
        .bind(link.id)
        .execute(&state.db)
        .await?;
    Ok(())
}

/// The other server ended the link: its titles and its account go, the link stays listed as
/// removed.
pub async fn removed(state: &AppState, id: i64) -> Result<(), ApiError> {
    forget(state, id).await?;
    close_account(state, id).await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE links SET status = 'removed', returned = 0, error = NULL, stamp = NULL, checked_at = {NOW} WHERE id = ?"
    )))
    .bind(id)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// Removes everything link `id` brought: its sources, the titles left with nothing to play, and
/// the libraries made for it. People's watch state stays (kept by provider id, `sync`).
pub async fn forget(state: &AppState, id: i64) -> Result<(), ApiError> {
    let touched = items_of(state, "link_id = ?1", id).await?;
    copy::unlinked(state, id).await?;
    sqlx::query("DELETE FROM linked_sources WHERE link_id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    sqlx::query("DELETE FROM libraries WHERE link_id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    release(state, Some(id)).await?;
    // What another link also has takes its info from that one, from its next check.
    sqlx::query("UPDATE links SET stamp = NULL")
        .execute(&state.db)
        .await?;
    tidy(state, touched).await
}

/// Titles with a source matching `filter` (a condition on `linked_sources`, the link as `?1`).
async fn items_of(state: &AppState, filter: &str, id: i64) -> Result<Vec<i64>, ApiError> {
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT item_id FROM linked_sources WHERE {filter}"
    )))
    .bind(id)
    .fetch_all(&state.db)
    .await?)
}

/// Removes the titles among `items` (and their seasons and shows) left with nothing to play, the
/// way a scan removes a title whose last file went.
async fn tidy(state: &AppState, items: Vec<i64>) -> Result<(), ApiError> {
    if items.is_empty() {
        return Ok(());
    }
    let ids = serde_json::to_string(&items).map_err(anyhow::Error::from)?;
    let libraries: Vec<i64> = sqlx::query_scalar(
        "SELECT DISTINCT library_id FROM items WHERE id IN (SELECT value FROM json_each(?))",
    )
    .bind(&ids)
    .fetch_all(&state.db)
    .await?;
    for library in libraries {
        let mut tx = crate::db::begin_write(&state.db).await?;
        crate::library::scan::remove_orphans(&mut tx, library).await?;
        tx.commit().await?;
    }
    Ok(())
}

/// Copies one shared library into its target: titles matched or made, their sources added, and
/// sources gone there removed. Returns the titles whose sources changed. `Err(Err)`: the other
/// server failed.
async fn copy_library(
    state: &AppState,
    link: &Link,
    link_library: i64,
    remote: i64,
    target: i64,
) -> Result<Vec<i64>, Result<ApiError, CallError>> {
    let mut touched: Vec<i64> =
        sqlx::query_scalar("SELECT DISTINCT item_id FROM linked_sources WHERE link_library_id = ?")
            .bind(link_library)
            .fetch_all(&state.db)
            .await
            .map_err(|e| Ok(e.into()))?;
    let kind: String = sqlx::query_scalar("SELECT kind FROM libraries WHERE id = ?")
        .bind(target)
        .fetch_one(&state.db)
        .await
        .map_err(|e| Ok(e.into()))?;
    let mut seen = HashSet::new();
    let mut after = 0;
    let mut made = false;
    loop {
        if kind == "music" {
            let page: music::MusicPage = get(
                state,
                link,
                &format!("/api/v1/federation/music?library={remote}&after={after}"),
            )
            .await
            .map_err(Err)?;
            if let Some(last) = page.albums.last() {
                state
                    .jobs
                    .step(&job(link.id), Some(last.album.title.clone()), 0);
            }
            made |= music::place_page(state, link.id, link_library, target, &page, &mut seen)
                .await
                .map_err(Ok)?;
            match page.next {
                Some(next) => after = next,
                None => break,
            }
            continue;
        }
        let page: CatalogPage = get(
            state,
            link,
            &format!("/api/v1/federation/catalog?library={remote}&after={after}"),
        )
        .await
        .map_err(Err)?;
        for title in &page.titles {
            state.jobs.step(&job(link.id), Some(title.title.clone()), 0);
            made |= place(
                state,
                link.id,
                link_library,
                target,
                &kind,
                title,
                &mut seen,
            )
            .await
            .map_err(Ok)?;
        }
        match page.next {
            Some(next) => after = next,
            None => break,
        }
    }
    let sources: Vec<(i64, i64, i64)> = sqlx::query_as(
        "SELECT id, remote_file_id, item_id FROM linked_sources WHERE link_library_id = ?",
    )
    .bind(link_library)
    .fetch_all(&state.db)
    .await
    .map_err(|e| Ok(e.into()))?;
    for (id, remote_file, item) in sources {
        if !seen.contains(&remote_file) {
            sqlx::query("DELETE FROM linked_sources WHERE id = ?")
                .bind(id)
                .execute(&state.db)
                .await
                .map_err(|e| Ok(e.into()))?;
            touched.push(item);
        }
    }
    if made {
        // New titles get their info and artwork, and the history people had of them comes back.
        state.metadata.request();
        if let Err(e) = crate::sync::apply_pending(&state.db).await {
            tracing::warn!(error = %e, "cannot apply pending watch state");
        }
    }
    Ok(touched)
}

/// Finds or makes `title` in library `target` (of `kind`), and records its files as sources.
/// Returns whether a title was made.
async fn place(
    state: &AppState,
    link_id: i64,
    link_library: i64,
    target: i64,
    kind: &str,
    title: &CatalogTitle,
    seen: &mut HashSet<i64>,
) -> Result<bool, ApiError> {
    let item_kind = match kind {
        "movies" => "movie",
        "shows" => "show",
        "other" => "video",
        _ => return Ok(false),
    };
    if title.kind != item_kind {
        return Ok(false);
    }
    let mut made = false;
    let id = match find_title(state, link_id, target, item_kind, title).await? {
        Some(id) => id,
        None => {
            made = true;
            sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "INSERT INTO items (library_id, kind, title, sort_title, match_key, year, overview, external_ids,
                                    provider_id, content_rating, min_age, metadata_status, added_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, {NOW}) RETURNING id"
            )))
            .bind(target)
            .bind(item_kind)
            .bind(&title.title)
            .bind(parse::sort_title(&title.title))
            .bind(match_key(link_id, item_kind, title))
            .bind(title.year)
            .bind(&title.overview)
            .bind(serde_json::to_string(&title.external_ids).map_err(anyhow::Error::from)?)
            .bind(&title.provider_id)
            .bind(&title.content_rating)
            .bind(title.min_age)
            .bind(if item_kind == "video" { "none" } else { "pending" })
            .fetch_one(&state.db)
            .await?
        }
    };
    let own = has_own_files(state, id).await?;
    if own && !title.matched {
        // That server has no info of its own to give: were it this one's, the two would copy each
        // other's without end.
        release_title(state, link_id, id).await?;
    }
    let linked = (!own || (title.matched && needs_info(state, id).await?))
        && copy_info(state, link_id, id, item_kind, title, own).await?;
    if !linked {
        // The linked server's artwork, where this title has none of its own yet.
        let (poster, backdrop) = (
            provider_image(title.poster.as_deref()),
            provider_image(title.backdrop.as_deref()),
        );
        if poster.is_some() || backdrop.is_some() {
            sqlx::query(
                "UPDATE items SET poster_remote = coalesce(poster_remote, ?), backdrop_remote = coalesce(backdrop_remote, ?)
                 WHERE id = ? AND (poster_remote IS NULL OR backdrop_remote IS NULL)",
            )
            .bind(poster)
            .bind(backdrop)
            .bind(id)
            .execute(&state.db)
            .await?;
        }
    }
    for file in &title.files {
        add_source(state, link_id, link_library, id, file, seen).await?;
    }
    for episode in &title.episodes {
        let season_title = if episode.season == 0 {
            "Specials".to_owned()
        } else {
            format!("Season {}", episode.season)
        };
        let (season, new_season) =
            child(state, id, "season", episode.season, &season_title).await?;
        let (item, new_episode) =
            child(state, season, "episode", episode.episode, &episode.title).await?;
        made |= new_season || new_episode;
        if linked {
            copy_child(
                state,
                link_id,
                season,
                episode.season_id,
                episode.season_poster,
                None,
            )
            .await?;
            copy_child(state, link_id, item, episode.id, true, Some(episode)).await?;
        }
        for file in &episode.files {
            add_source(state, link_id, link_library, item, file, seen).await?;
        }
    }
    Ok(made)
}

/// Whether item `id` (or a season or episode of it) has files of this server's own.
async fn has_own_files(state: &AppState, id: i64) -> Result<bool, ApiError> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM media_files f WHERE f.item_id = ?1
                        OR f.item_id IN (SELECT e.id FROM items s JOIN items e ON e.parent_id = s.id
                                         WHERE s.parent_id = ?1))",
    )
    .bind(id)
    .fetch_one(&state.db)
    .await?)
}

/// Whether `id`, a movie with files here, can't be matched here: no TMDB key, no NFO, no match yet.
async fn needs_info(state: &AppState, id: i64) -> Result<bool, ApiError> {
    Ok(sqlx::query_scalar(
        "SELECT kind = 'movie' AND local_nfo IS NULL AND metadata_status IN ('pending', 'failed', 'linked')
            AND NOT EXISTS (SELECT 1 FROM settings WHERE key = ? AND value != '')
         FROM items WHERE id = ?",
    )
    .bind(SETTING_TMDB_KEY)
    .bind(id)
    .fetch_one(&state.db)
    .await?)
}

/// Gives movies with files here that took a linked server's info (any's, or `link`'s) back to this
/// server's own matching. They keep that info until matched.
pub async fn release(state: &AppState, link: Option<i64>) -> Result<(), ApiError> {
    sqlx::query(
        "UPDATE items SET metadata_status = 'pending', link_id = NULL, link_remote_id = NULL,
            link_updated = NULL, link_poster = 0, link_backdrop = 0
         WHERE kind = 'movie' AND metadata_status = 'linked' AND (?1 IS NULL OR link_id = ?1)
           AND EXISTS (SELECT 1 FROM media_files f WHERE f.item_id = items.id)",
    )
    .bind(link)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// Gives movie `id` back to this server's own matching, when it took link `link`'s info.
async fn release_title(state: &AppState, link: i64, id: i64) -> Result<(), ApiError> {
    sqlx::query(
        "UPDATE items SET metadata_status = 'pending', link_id = NULL, link_remote_id = NULL,
            link_updated = NULL, link_poster = 0, link_backdrop = 0
         WHERE id = ? AND kind = 'movie' AND metadata_status = 'linked' AND link_id = ?",
    )
    .bind(id)
    .bind(link)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// Makes `id` take its info from `title` of link `link_id` when it changed there (fields an admin
/// locked stay; with files of its `own`, so does the key their scan finds it by). Returns false
/// when another link gives it its info.
async fn copy_info(
    state: &AppState,
    link_id: i64,
    id: i64,
    kind: &str,
    title: &CatalogTitle,
    own: bool,
) -> Result<bool, ApiError> {
    let mine: Option<i64> = sqlx::query_scalar(
        "UPDATE items SET link_id = ?1, link_remote_id = ?2, link_poster = ?3, link_backdrop = ?4,
            metadata_status = CASE WHEN kind = 'video' THEN metadata_status ELSE 'linked' END
         WHERE id = ?5 AND (link_id IS NULL OR link_id = ?1) RETURNING id",
    )
    .bind(link_id)
    .bind(title.id)
    .bind(title.has_poster)
    .bind(title.has_backdrop)
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    if mine.is_none() {
        return Ok(false);
    }
    let changed = sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE items SET title = {}, sort_title = {}, match_key = CASE WHEN ?19 THEN match_key ELSE ?3 END, year = {}, overview = {},
            air_date = {}, tagline = {}, genres = {}, studios = {}, external_ids = ?10,
            provider_id = ?11, content_rating = ?12, min_age = ?13, runtime = ?14, scores = ?15,
            trailer_key = ?16, link_updated = ?17, metadata_updated_at = {NOW},
            poster = NULL, backdrop = NULL, colors = CASE WHEN local_poster IS NOT NULL THEN colors END
         WHERE id = ?18 AND link_updated IS NOT ?17",
        unless_locked("title", "?1"),
        unless_locked("sort_title", "?2"),
        unless_locked("year", "?4"),
        unless_locked("overview", "?5"),
        unless_locked("air_date", "?6"),
        unless_locked("tagline", "?7"),
        unless_locked("genres", "?8"),
        unless_locked("studios", "?9"),
    )))
    .bind(&title.title)
    .bind(parse::sort_title(&title.title))
    .bind(match_key(link_id, kind, title))
    .bind(title.year)
    .bind(&title.overview)
    .bind(&title.air_date)
    .bind(&title.tagline)
    .bind(to_json(&title.genres)?)
    .bind(to_json(&title.studios)?)
    .bind(to_json(&title.external_ids)?)
    .bind(&title.provider_id)
    .bind(&title.content_rating)
    .bind(title.min_age)
    .bind(title.runtime)
    .bind(to_json(&title.scores)?)
    .bind(&title.trailer_key)
    .bind(&title.updated)
    .bind(id)
    .bind(own)
    .execute(&state.db)
    .await?
    .rows_affected()
        > 0;
    if changed {
        // Its artwork may have changed too: fetched again from the linked server when next shown.
        for kind in ["poster", "backdrop"] {
            crate::metadata::images::clear(&state.metadata.images_dir, id, kind).await?;
        }
    }
    Ok(true)
}

/// Makes a season or episode of a title here only through link `link_id` take the linked
/// server's: its item (`remote`, absent from older servers), and an episode's info.
async fn copy_child(
    state: &AppState,
    link_id: i64,
    id: i64,
    remote: Option<i64>,
    has_poster: bool,
    episode: Option<&CatalogEpisode>,
) -> Result<(), ApiError> {
    let Some(remote) = remote else {
        return Ok(());
    };
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE items SET link_id = ?1, link_remote_id = ?2, link_poster = ?3, metadata_status = 'linked',
            title = coalesce({}, title), overview = coalesce({}, overview), air_date = coalesce({}, air_date)
         WHERE id = ?7",
        unless_locked("title", "?4"),
        unless_locked("overview", "?5"),
        unless_locked("air_date", "?6"),
    )))
    .bind(link_id)
    .bind(remote)
    .bind(has_poster)
    .bind(episode.map(|e| &e.title))
    .bind(episode.and_then(|e| e.overview.as_ref()))
    .bind(episode.and_then(|e| e.air_date.as_ref()))
    .bind(id)
    .execute(&state.db)
    .await?;
    Ok(())
}

fn to_json(value: &impl Serialize) -> Result<String, ApiError> {
    Ok(serde_json::to_string(value).map_err(anyhow::Error::from)?)
}

/// The key a scan gives the same title, so a file added here later joins it.
fn match_key(link_id: i64, kind: &str, title: &CatalogTitle) -> String {
    match kind {
        "movie" => format!(
            "{}|{}",
            parse::normalize(&title.title),
            title.year.unwrap_or(0)
        ),
        "show" => parse::normalize(&title.title),
        _ => format!("link:{link_id}:{}", title.id),
    }
}

/// This server's title for `title`: by TMDB, IMDb or TVDB id in any folder library of its kind
/// (the target first), else the one made for it before in `target`.
async fn find_title(
    state: &AppState,
    link_id: i64,
    target: i64,
    kind: &str,
    title: &CatalogTitle,
) -> Result<Option<i64>, ApiError> {
    let ids = |name: &str| {
        title
            .external_ids
            .get(name)
            .filter(|v| !v.is_empty())
            .cloned()
    };
    let (tmdb, imdb, tvdb) = (ids("tmdb"), ids("imdb"), ids("thetvdb"));
    if kind != "video" && (tmdb.is_some() || imdb.is_some() || tvdb.is_some()) {
        let found: Option<i64> = sqlx::query_scalar(
            "SELECT i.id FROM items i JOIN libraries l ON l.id = i.library_id
             WHERE i.parent_id IS NULL AND i.kind = ?1 AND l.source = 'folders'
               AND (json_extract(i.external_ids, '$.tmdb') = ?2
                    OR json_extract(i.external_ids, '$.imdb') = ?3
                    OR json_extract(i.external_ids, '$.thetvdb') = ?4)
             ORDER BY coalesce(json_extract(i.external_ids, '$.tmdb') = ?2, 0) DESC,
                      coalesce(json_extract(i.external_ids, '$.imdb') = ?3, 0) DESC,
                      i.library_id = ?5 DESC, i.id
             LIMIT 1",
        )
        .bind(kind)
        .bind(&tmdb)
        .bind(&imdb)
        .bind(&tvdb)
        .bind(target)
        .fetch_optional(&state.db)
        .await?;
        if found.is_some() {
            return Ok(found);
        }
    }
    // The one made for it before, even renamed since.
    let made: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM items WHERE library_id = ? AND parent_id IS NULL AND link_id = ? AND link_remote_id = ?",
    )
    .bind(target)
    .bind(link_id)
    .bind(title.id)
    .fetch_optional(&state.db)
    .await?;
    if made.is_some() {
        return Ok(made);
    }
    Ok(sqlx::query_scalar(
        "SELECT id FROM items WHERE library_id = ? AND parent_id IS NULL AND kind = ? AND match_key = ?",
    )
    .bind(target)
    .bind(kind)
    .bind(match_key(link_id, kind, title))
    .fetch_optional(&state.db)
    .await?)
}

/// The season or episode `index` under `parent`, made when missing. Returns it and whether it was made.
async fn child(
    state: &AppState,
    parent: i64,
    kind: &str,
    index: i64,
    title: &str,
) -> Result<(i64, bool), ApiError> {
    if let Some(id) = sqlx::query_scalar(
        "SELECT id FROM items WHERE parent_id = ? AND kind = ? AND index_number = ?",
    )
    .bind(parent)
    .bind(kind)
    .bind(index)
    .fetch_optional(&state.db)
    .await?
    {
        return Ok((id, false));
    }
    let id = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, index_number, metadata_status, added_at)
         SELECT library_id, id, ?2, ?3, ?4, ?5, ?6, 'pending', {NOW} FROM items WHERE id = ?1 RETURNING id"
    )))
    .bind(parent)
    .bind(kind)
    .bind(title)
    .bind(parse::sort_title(title))
    .bind(index.to_string())
    .bind(index)
    .fetch_one(&state.db)
    .await?;
    Ok((id, true))
}

async fn add_source(
    state: &AppState,
    link_id: i64,
    link_library: i64,
    item: i64,
    file: &CatalogFile,
    seen: &mut HashSet<i64>,
) -> Result<(), ApiError> {
    seen.insert(file.id);
    sqlx::query(
        "INSERT INTO linked_sources (link_id, link_library_id, item_id, remote_file_id, width, height, hdr, size, length)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (link_id, remote_file_id) DO UPDATE SET link_library_id = excluded.link_library_id,
            item_id = excluded.item_id, width = excluded.width, height = excluded.height, hdr = excluded.hdr,
            size = excluded.size, length = excluded.length",
    )
    .bind(link_id)
    .bind(link_library)
    .bind(item)
    .bind(file.id)
    .bind(file.width)
    .bind(file.height)
    .bind(file.hdr)
    .bind(file.size)
    .bind(file.length)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// Item `id`'s files: its own, and its linked sources (shown and not removed). With linked ones,
/// the best first: reachable, then the highest resolution, then HDR, then this server's own.
#[allow(clippy::type_complexity)]
pub async fn files(state: &AppState, id: i64) -> Result<Vec<MediaFile>, ApiError> {
    let own: Vec<(i64, String, i64, Option<i64>, Option<i64>, bool)> = sqlx::query_as(
        "SELECT id, path, size, CAST(json_extract(probe, '$.video[0].width') AS INTEGER),
                CAST(json_extract(probe, '$.video[0].height') AS INTEGER),
                json_extract(probe, '$.video[0].hdr') IS NOT NULL
         FROM media_files WHERE item_id = ? ORDER BY path",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    let mut files: Vec<MediaFile> = own
        .into_iter()
        .map(|(id, path, size, width, height, hdr)| MediaFile {
            id,
            file_name: std::path::Path::new(&path)
                .file_name()
                .map_or(path.clone(), |n| n.to_string_lossy().into_owned()),
            size,
            server: None,
            reachable: true,
            width,
            height,
            hdr,
        })
        .collect();
    let linked: Vec<(i64, String, i64, Option<i64>, Option<i64>, bool, bool)> = sqlx::query_as(
        "SELECT s.id, l.server_name, s.size, s.width, s.height, s.hdr, l.status = 'active'
         FROM linked_sources s JOIN links l ON l.id = s.link_id
         JOIN link_libraries ll ON ll.id = s.link_library_id
         WHERE s.item_id = ? AND l.status != 'removed' AND ll.target_library_id IS NOT NULL
         ORDER BY s.id",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    if linked.is_empty() {
        return Ok(files);
    }
    files.extend(
        linked.into_iter().map(
            |(id, server, size, width, height, hdr, reachable)| MediaFile {
                id: -id,
                file_name: format!("On {server}"),
                size,
                server: Some(server),
                reachable,
                width,
                height,
                hdr,
            },
        ),
    );
    files.sort_by_key(|f| {
        (
            !f.reachable,
            std::cmp::Reverse(f.height.unwrap_or(0)),
            !f.hdr,
            f.server.is_some(),
        )
    });
    Ok(files)
}

/// A session opened on a linked server for a person here.
struct Opened {
    server_key: String,
    user_id: i64,
    device: i64,
    at: Instant,
    /// The linked source it plays, and where the stream is (a path of that server).
    source: i64,
    url: String,
    /// For a song: the name its server counts this device's songs under.
    listener: Option<String>,
}

/// Sessions opened on linked servers, by session id: stopping one here stops it there.
static OPENED: LazyLock<Mutex<HashMap<String, Opened>>> = LazyLock::new(Default::default);

/// Songs a device has open at once on a linked server: the one before, the one playing and the next.
const SONGS_OPEN: usize = 3;

/// What a song file may hold, as FFmpeg names it.
const SONG_CODECS: &[&str] = &[
    "aac",
    "ac3",
    "alac",
    "ape",
    "dsd_lsbf",
    "dsd_lsbf_planar",
    "dsd_msbf",
    "dsd_msbf_planar",
    "eac3",
    "flac",
    "mp2",
    "mp3",
    "opus",
    "pcm_f32le",
    "pcm_s16be",
    "pcm_s16le",
    "pcm_s24be",
    "pcm_s24le",
    "pcm_s32le",
    "vorbis",
    "wavpack",
    "wmalossless",
    "wmav2",
];

/// Plays linked source `source` for `current`: the session is opened on its server with the
/// link's token, and its URLs lead there (its own address), or through this server.
pub async fn start(
    state: &AppState,
    current: &CurrentUser,
    source: i64,
    mut request: PlaybackRequest,
) -> Result<PlaybackSession, ApiError> {
    let row: Option<(i64, i64, i64, bool)> = sqlx::query_as(
        "SELECT s.item_id, s.link_id, s.remote_file_id, ll.kind = 'music' FROM linked_sources s
         JOIN link_libraries ll ON ll.id = s.link_library_id
         WHERE s.id = ? AND ll.target_library_id IS NOT NULL",
    )
    .bind(source)
    .fetch_optional(&state.db)
    .await?;
    let Some((item, link_id, remote_file, song)) = row else {
        return Err(ApiError::NotFound);
    };
    crate::api::items::visible_item(state, current, item).await?;
    let link = link(state, link_id).await?.ok_or(ApiError::NotFound)?;
    if link.status == "removed" {
        return Err(ApiError::NotFound);
    }
    // A device plays one thing: the session it had there (a seek, the next episode) stops first,
    // so the link's stream count stays right. Songs are loaded ahead of their turn, and count as one.
    let keep = if song { SONGS_OPEN - 1 } else { 0 };
    let listener = stop_device(state, (current.user.id, current.session_id), keep);
    request.listener = song.then(|| listener.unwrap_or_else(auth::new_token));
    let listener = request.listener.clone();
    // The LAN address (casting) is this server's; the other one only streams.
    let lan = std::mem::take(&mut request.lan);
    let body = serde_json::to_vec(&request).map_err(anyhow::Error::from)?;
    let answer = send(
        state,
        &link.server_key,
        Method::POST,
        &format!("/api/v1/files/{remote_file}/playback"),
        Some(&link.token),
        Some(body),
    )
    .await;
    let bytes = match answer {
        Ok(bytes) => bytes,
        Err(CallError::Refused(StatusCode::UNAUTHORIZED, _)) => {
            removed(state, link_id).await?;
            return Err(ApiError::NotFound);
        }
        Err(CallError::Refused(StatusCode::NOT_FOUND, _)) => return Err(ApiError::NotFound),
        Err(CallError::Refused(StatusCode::TOO_MANY_REQUESTS, detail)) => {
            return Err(ApiError::Rejected(
                StatusCode::TOO_MANY_REQUESTS,
                format!("{} is busy: {detail}", link.server_name),
            ));
        }
        Err(CallError::Refused(status, detail)) => return Err(ApiError::Rejected(status, detail)),
        Err(e @ CallError::Unreachable(_)) => {
            unreachable(state, link_id, &describe(&e)).await?;
            return Err(ApiError::Rejected(
                StatusCode::BAD_GATEWAY,
                format!("On {}, not reachable now", link.server_name),
            ));
        }
    };
    let mut session: PlaybackSession =
        serde_json::from_slice(&bytes).context("a linked server's playback session")?;
    let url = session.url.clone();
    // A speaker or a TV asks this server: many can't open another's https address.
    match link.address.as_ref().filter(|_| !lan) {
        Some(address) => session.on_lan(address.trim_end_matches('/')),
        None => session.on_lan(&format!("/api/v1/linked-servers/{link_id}/relay")),
    }
    let mut opened = OPENED.lock().expect("linked sessions");
    // Sessions never stopped (an app gone) end on their own there.
    opened.retain(|_, o| o.at.elapsed() < Duration::from_secs(24 * 3600));
    opened.insert(
        session.session_id.clone(),
        Opened {
            server_key: link.server_key,
            user_id: current.user.id,
            device: current.session_id,
            at: Instant::now(),
            source,
            url,
            listener,
        },
    );
    Ok(session)
}

/// Stops session `id` on the linked server it was opened on; false when it wasn't.
pub async fn stop(state: &AppState, id: &str) -> bool {
    let Some(opened) = OPENED.lock().expect("linked sessions").remove(id) else {
        return false;
    };
    stop_there(state, opened.server_key, id.to_owned());
    true
}

/// Stops what a person's device had open on linked servers, but its `keep` newest songs; returns
/// the name those are counted under.
fn stop_device(state: &AppState, (user_id, device): (i64, i64), keep: usize) -> Option<String> {
    let mut opened = OPENED.lock().expect("linked sessions");
    let mut mine: Vec<(Instant, String, Option<String>)> = opened
        .iter()
        .filter(|(_, o)| o.user_id == user_id && o.device == device)
        .map(|(id, o)| (o.at, id.clone(), o.listener.clone()))
        .collect();
    mine.sort_by_key(|(at, _, listener)| (listener.is_none(), std::cmp::Reverse(*at)));
    let songs = mine.iter().take_while(|(_, _, l)| l.is_some()).count();
    let gone = mine.split_off(keep.min(songs));
    for (_, id, _) in gone {
        if let Some(o) = opened.remove(&id) {
            stop_there(state, o.server_key, id);
        }
    }
    mine.into_iter()
        .next()
        .and_then(|(_, _, listener)| listener)
}

/// A GET of the linked server `key`'s playback path `uri`, its answer passed on.
pub async fn relay(
    state: &AppState,
    key: &str,
    uri: String,
    headers: &HeaderMap,
) -> Result<Response, ApiError> {
    let mut request = Request::get(uri);
    if let Some(range) = headers.get(header::RANGE) {
        request = request.header(header::RANGE, range);
    }
    let request = request.body(Body::empty()).map_err(anyhow::Error::from)?;
    let node = crate::remote::node_id(key).map_err(|e| ApiError::BadRequest(e.to_string()))?;
    // shortcut: one iroh connection per request (each segment); pooling would save a handshake each.
    let response = state.remote.request(node, request).await.map_err(|e| {
        ApiError::Rejected(StatusCode::BAD_GATEWAY, format!("not reachable now: {e:#}"))
    })?;
    let mut out = Response::builder().status(response.status());
    for name in [
        header::CONTENT_TYPE,
        header::CONTENT_LENGTH,
        header::CONTENT_RANGE,
        header::ACCEPT_RANGES,
        header::CACHE_CONTROL,
    ] {
        if let Some(value) = response.headers().get(&name) {
            out = out.header(name, value);
        }
    }
    Ok(out
        .body(Body::new(response.into_body()))
        .map_err(anyhow::Error::from)?)
}

/// A linked song for a music app (Subsonic, Jellyfin), which takes one stream from this server:
/// the original with ranges, or (`convert`: kbit/s, and where to start in s) an MP3 of it.
pub async fn song(
    state: &AppState,
    current: &CurrentUser,
    source: i64,
    convert: Option<(i64, Option<i64>)>,
    headers: &HeaderMap,
) -> Result<Response, ApiError> {
    // These apps ask for a song in many ranges: they share its session.
    let open = {
        let opened = OPENED.lock().expect("linked sessions");
        opened
            .values()
            .find(|o| {
                convert.is_none()
                    && o.source == source
                    && o.url.ends_with("/file")
                    && (o.user_id, o.device) == (current.user.id, current.session_id)
            })
            .map(|o| (o.server_key.clone(), o.url.clone()))
    };
    if let Some((key, url)) = open {
        let response = relay(state, &key, url, headers).await?;
        if response.status() != StatusCode::NOT_FOUND {
            return Ok(response);
        }
    }
    let formats = |list: &[&str]| list.iter().map(|f| (*f).to_owned()).collect();
    let capabilities = if convert.is_some() {
        Capabilities {
            containers: formats(&["mp3"]),
            audio_codecs: formats(&["mp3"]),
            ..Capabilities::default()
        }
    } else {
        // Asked for as it is: whatever it is (its codec may not be known yet).
        let name: String =
            sqlx::query_scalar("SELECT coalesce(file_name, '') FROM linked_sources WHERE id = ?")
                .bind(source)
                .fetch_optional(&state.db)
                .await?
                .ok_or(ApiError::NotFound)?;
        Capabilities {
            containers: vec![crate::media::container(std::path::Path::new(&name))],
            audio_codecs: formats(SONG_CODECS),
            max_audio_channels: Some(i64::MAX),
            ..Capabilities::default()
        }
    };
    let request = PlaybackRequest {
        capabilities,
        max_bitrate: convert.map(|(kbps, _)| kbps * 1000),
        start: convert.and_then(|(_, offset)| offset).map(|s| s as f64),
        progressive: true,
        ..PlaybackRequest::default()
    };
    let session = start(state, current, source, request).await?;
    let (key, url) = OPENED
        .lock()
        .expect("linked sessions")
        .get(&session.session_id)
        .map(|o| (o.server_key.clone(), o.url.clone()))
        .ok_or(ApiError::NotFound)?;
    relay(state, &key, url, headers).await
}

/// The lyrics the linked server has of song `id`, here only through it; `None` when it has none or
/// can't be reached.
pub async fn lyrics(
    state: &AppState,
    id: i64,
) -> Result<Option<crate::library::lyrics::Lyrics>, ApiError> {
    let row: Option<(i64, i64)> = sqlx::query_as(
        "SELECT link_id, link_remote_id FROM items WHERE id = ? AND link_id IS NOT NULL AND link_remote_id IS NOT NULL",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    let Some((link_id, remote)) = row else {
        return Ok(None);
    };
    let Some(link) = link(state, link_id)
        .await?
        .filter(|l| l.status != "removed")
    else {
        return Ok(None);
    };
    Ok(get(state, &link, &format!("/api/v1/items/{remote}/lyrics"))
        .await
        .ok())
}

fn stop_there(state: &AppState, key: String, id: String) {
    let state = state.clone();
    tokio::spawn(async move {
        let _ = send(
            &state,
            &key,
            Method::DELETE,
            &format!("/api/v1/playback/{id}"),
            None,
            None,
        )
        .await;
    });
}

/// Sharing side: a play of file `file` by a linked server's account keeps to the link's stream
/// maximum and bitrate cap, and is recorded for the link's activity. Others pass.
pub async fn admit(
    state: &AppState,
    current: &CurrentUser,
    file: i64,
    request: &mut PlaybackRequest,
) -> Result<(), ApiError> {
    let limits: Option<(Option<i64>, Option<i64>)> =
        sqlx::query_as("SELECT max_streams, max_bitrate FROM server_links WHERE user_id = ?")
            .bind(current.user.id)
            .fetch_optional(&state.db)
            .await?;
    let Some((max_streams, max_bitrate)) = limits else {
        return Ok(());
    };
    if let Some(max) = max_streams {
        let playing = state
            .transcoder
            .playing(current.user.id, request.listener.as_deref()) as i64;
        if playing >= max {
            return Err(ApiError::Rejected(
                StatusCode::TOO_MANY_REQUESTS,
                format!(
                    "it plays {max} stream{} at a time for this server",
                    if max == 1 { "" } else { "s" }
                ),
            ));
        }
    }
    if let Some(cap) = max_bitrate {
        request.max_bitrate = Some(request.max_bitrate.map_or(cap, |b| b.min(cap)));
    }
    note(state, current.user.id, file, false).await
}

/// Records file `file` played, or downloaded (`copied`), by linked server account `user`: the newest are kept.
pub async fn note(state: &AppState, user: i64, file: i64, copied: bool) -> Result<(), ApiError> {
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO link_plays (user_id, item_id, at, copied) SELECT ?, item_id, {NOW}, ? FROM media_files WHERE id = ?"
    )))
    .bind(user)
    .bind(copied)
    .bind(file)
    .execute(&state.db)
    .await?;
    sqlx::query(
        "DELETE FROM link_plays WHERE user_id = ?1 AND rowid NOT IN
            (SELECT rowid FROM link_plays WHERE user_id = ?1 ORDER BY at DESC, rowid DESC LIMIT ?2)",
    )
    .bind(user)
    .bind(RECENT_PLAYS)
    .execute(&state.db)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::provider_image;

    #[test]
    fn only_provider_images_are_taken() {
        for good in [
            "https://image.tmdb.org/t/p/original/a.jpg",
            "https://artworks.thetvdb.com/banners/b.jpg",
            "https://static.tvmaze.com/uploads/c.jpg",
        ] {
            assert_eq!(provider_image(Some(good)), Some(good));
        }
        for bad in [
            "http://image.tmdb.org/t/p/a.jpg",
            "https://image.tmdb.org:8443/a.jpg",
            "https://user@image.tmdb.org/a.jpg",
            "https://image.tmdb.org.evil.com/a.jpg",
            "https://127.0.0.1/a.jpg",
            "https://localhost/a.jpg",
            "file:///etc/passwd",
            "not a url",
        ] {
            assert_eq!(provider_image(Some(bad)), None, "{bad}");
        }
        assert_eq!(provider_image(None), None);
    }
}
