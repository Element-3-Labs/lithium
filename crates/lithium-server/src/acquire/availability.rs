//! Whether a streaming library's titles can be played: each title is searched on the indexers by
//! its ids (within their budgets), and the best release its library's quality profile accepts is
//! kept. Titles without one are hidden, and checked again later.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::Result;
use tracing::{info, warn};

use super::budget::Origin;
use super::indexer::{Release, SearchQuery};
use crate::AppState;
use crate::library::{LibraryKind, parse};

/// Titles checked per run (each is one search per indexer).
const PER_RUN: i64 = 20;
/// How often the checker looks for titles due a check.
const EVERY: Duration = Duration::from_secs(5 * 60);

/// Runs the checks in the background, one run at a time.
#[derive(Default)]
pub struct Checker {
    /// Running, and asked to run again when done.
    state: Mutex<(bool, bool)>,
}

impl Checker {
    /// Checks the titles that are due, soon.
    pub fn request(self: &Arc<Self>, state: &AppState) {
        {
            let mut flags = self.state.lock().expect("checker lock");
            if flags.0 {
                flags.1 = true;
                return;
            }
            *flags = (true, false);
        }
        let (this, state) = (Arc::clone(self), state.clone());
        tokio::spawn(async move {
            loop {
                match check_due(&state).await {
                    Ok(checked) if checked > 0 => info!(checked, "streaming titles checked"),
                    Ok(_) => {}
                    Err(e) => warn!(error = format!("{e:#}"), "availability checks failed"),
                }
                let mut flags = this.state.lock().expect("checker lock");
                if !flags.1 {
                    flags.0 = false;
                    return;
                }
                flags.1 = false;
            }
        });
    }

    /// Waits until no run is going (tests).
    pub async fn wait_idle(&self) {
        while self.state.lock().expect("checker lock").0 {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }
}

/// Checks due titles every few minutes, and as soon as the metadata agent matched new ones
/// (`metadata.updated`): a title is searched by its ids, which matching gives it.
pub fn spawn(state: AppState) {
    let mut events = state.events.subscribe();
    let listener = state.clone();
    tokio::spawn(async move {
        loop {
            match events.recv().await {
                Ok(message) if message.contains("\"metadata.updated\"") => {
                    listener.availability.request(&listener);
                }
                Ok(_) | Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {}
                Err(tokio::sync::broadcast::error::RecvError::Closed) => return,
            }
        }
    });
    tokio::spawn(async move {
        let mut every = tokio::time::interval(EVERY);
        loop {
            every.tick().await;
            state.availability.request(&state);
        }
    });
}

/// A streaming library's title, as searched.
#[derive(sqlx::FromRow)]
pub struct Due {
    item_id: i64,
    kind: LibraryKind,
    title: String,
    year: Option<i64>,
    runtime: Option<i64>,
    external_ids: sqlx::types::Json<BTreeMap<String, String>>,
    metadata_status: String,
    misses: i64,
    profile_id: Option<i64>,
    /// The library's indexers; none: every enabled one.
    indexer_ids: Option<sqlx::types::Json<Vec<i64>>>,
    /// The library's languages; empty: any.
    languages: sqlx::types::Json<Vec<String>>,
}

impl Due {
    fn only(&self) -> Option<&[i64]> {
        self.indexer_ids.as_ref().map(|ids| ids.0.as_slice())
    }
}

/// Checks up to [`PER_RUN`] titles that are due, oldest first; returns how many were checked.
/// Stops early when every indexer is resting or over its budget.
pub async fn check_due(state: &AppState) -> Result<usize> {
    let due: Vec<Due> = sqlx::query_as(
        "SELECT a.item_id, l.kind, i.title, i.year, i.runtime, i.external_ids, i.metadata_status, a.misses,
                l.quality_profile_id AS profile_id, l.indexer_ids, l.languages
         FROM availability a JOIN items i ON i.id = a.item_id JOIN libraries l ON l.id = i.library_id
         WHERE a.next_check_at <= strftime('%Y-%m-%dT%H:%M:%SZ', 'now') AND i.metadata_status != 'pending'
         ORDER BY a.next_check_at, a.item_id LIMIT ?",
    )
    .bind(PER_RUN)
    .fetch_all(&state.db)
    .await?;
    let mut checked = 0;
    for title in due {
        // Nothing to search for this title's library now (spent, resting, or none chosen): it
        // waits, without a miss; other libraries' titles go on.
        if !any_indexer_free(state, title.only()).await? {
            continue;
        }
        let found = match title.metadata_status.as_str() {
            // Without metadata there are no ids to search by: not playable until it matches.
            "matched" => {
                let found = accepted(state, &title, None, Origin::Background, &[]).await?;
                // Nothing found and no indexer left free: they failed or were spent, so this
                // says nothing about the title. It stays due.
                if found.is_empty() && !any_indexer_free(state, title.only()).await? {
                    continue;
                }
                found
            }
            _ => Vec::new(),
        };
        record(state, &title, &found).await?;
        checked += 1;
    }
    Ok(checked)
}

/// Whether a background search would reach at least one enabled indexer that allows streaming
/// (of `only`) now.
async fn any_indexer_free(state: &AppState, only: Option<&[i64]>) -> Result<bool> {
    let indexers: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT id, searches_per_hour FROM indexers WHERE enabled AND allow_streaming",
    )
    .fetch_all(&state.db)
    .await?;
    Ok(indexers
        .into_iter()
        .filter(|(id, _)| only.is_none_or(|ids| ids.contains(id)))
        .any(|(id, per_hour)| state.budgets.resumes_in(id, per_hour).is_none()))
}

/// The search for a title: by its ids, with its name as text for indexers without id search.
fn query_of(title: &Due) -> SearchQuery {
    let id = |key: &str| title.external_ids.get(key).cloned();
    match title.kind {
        LibraryKind::Movies => SearchQuery {
            q: Some(match title.year {
                Some(year) => format!("{} {year}", title.title),
                None => title.title.clone(),
            }),
            kind: Some("movie".into()),
            imdb: id("imdb"),
            tmdb: id("tmdb"),
            runtime: title.runtime,
            ..SearchQuery::default()
        },
        _ => SearchQuery {
            q: Some(title.title.clone()),
            kind: Some("show".into()),
            tvdb: id("thetvdb"),
            imdb: id("imdb"),
            ..SearchQuery::default()
        },
    }
}

/// Whether `release` is this title: by an id it carries, else by its parsed name (and year).
fn names(title: &Due, release: &Release) -> bool {
    let id = |key: &str| title.external_ids.get(key);
    let by_id = |carried: &Option<String>, key: &str| {
        carried.as_deref().zip(id(key)).is_some_and(|(a, b)| {
            a.trim_start_matches("tt").trim_start_matches('0')
                == b.trim_start_matches("tt").trim_start_matches('0')
        })
    };
    if by_id(&release.imdb_id, "imdb") || by_id(&release.tvdb_id, "thetvdb") {
        return true;
    }
    let same_name = parse::normalize(&release.info.title) == parse::normalize(&title.title);
    match title.kind {
        LibraryKind::Movies => {
            same_name
                && release.info.season.is_none()
                && match (release.info.year, title.year) {
                    (Some(a), Some(b)) => (a - b).abs() <= 1,
                    _ => true,
                }
        }
        _ => same_name && release.info.season.is_some(),
    }
}

/// A release kept for a title.
pub struct Kept {
    pub release: Release,
    pub quality: String,
}

/// Someone asked for title `item_id` again: found without a release more than an hour ago, it is
/// checked again (back to `pending`, shown as being checked). Returns whether it was.
pub async fn ask_again(state: &AppState, item_id: i64) -> Result<bool> {
    let reopened = sqlx::query(
        "UPDATE availability SET state = 'pending', next_check_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
         WHERE item_id = ? AND state = 'unavailable'
           AND (checked_at IS NULL OR checked_at <= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 hour'))",
    )
    .bind(item_id)
    .execute(&state.db)
    .await?
    .rows_affected();
    Ok(reopened > 0)
}

/// Checks title `item_id` now, outside the search budget, while it waits for a check: a title
/// someone asked for doesn't wait behind the queue. Waits up to a minute for its metadata (the
/// ids it is searched by), then tells the library's pages (`metadata.updated`).
pub async fn check_now(state: &AppState, item_id: i64) -> Result<()> {
    for _ in 0..120 {
        let Some(title) = title(state, item_id).await? else {
            return Ok(());
        };
        let first: bool =
            sqlx::query_scalar("SELECT state = 'pending' FROM availability WHERE item_id = ?")
                .bind(item_id)
                .fetch_one(&state.db)
                .await?;
        if !first {
            return Ok(());
        }
        match title.metadata_status.as_str() {
            "pending" => {
                state.metadata.request();
                tokio::time::sleep(Duration::from_millis(500)).await;
            }
            // Unmatched: no ids to search by; the background check records it.
            "matched" => {
                let found = accepted(state, &title, None, Origin::Direct, &[]).await?;
                // Nothing found and every indexer failed or resting: that says nothing about the
                // title, which stays due (as in `check_due`).
                if found.is_empty() && !any_indexer_free(state, title.only()).await? {
                    return Ok(());
                }
                record(state, &title, &found).await?;
                let library_id: i64 =
                    sqlx::query_scalar("SELECT library_id FROM items WHERE id = ?")
                        .bind(item_id)
                        .fetch_one(&state.db)
                        .await?;
                state.events.publish(
                    "metadata.updated",
                    serde_json::json!({ "library_id": library_id }),
                );
                return Ok(());
            }
            _ => return Ok(()),
        }
    }
    Ok(())
}

/// A streaming title by its item id (a movie or a show), as the checker reads it.
pub async fn title(state: &AppState, item_id: i64) -> Result<Option<Due>> {
    Ok(sqlx::query_as(
        "SELECT a.item_id, l.kind, i.title, i.year, i.runtime, i.external_ids, i.metadata_status, a.misses,
                l.quality_profile_id AS profile_id, l.indexer_ids, l.languages
         FROM availability a JOIN items i ON i.id = a.item_id JOIN libraries l ON l.id = i.library_id
         WHERE a.item_id = ?",
    )
    .bind(item_id)
    .fetch_optional(&state.db)
    .await?)
}

/// The torrent releases naming a title — and, for `episode` (season, number), holding that
/// episode or its whole season — that its library's profile accepts, in one of `languages` (empty:
/// the library's), with enough seeders; best first.
pub async fn accepted(
    state: &AppState,
    title: &Due,
    episode: Option<(i64, i64)>,
    origin: Origin,
    languages: &[String],
) -> Result<Vec<Kept>> {
    let wanted = if languages.is_empty() {
        title.languages.0.as_slice()
    } else {
        languages
    };
    let mut query = query_of(title);
    query.languages = wanted.to_vec();
    if let Some((season, _)) = episode {
        query.season = Some(season);
    }
    let releases = crate::api::indexers::search_all(state, &query, origin, title.only(), true)
        .await
        .map_err(|e| anyhow::anyhow!("{e}"))?;
    let rules = match title.profile_id {
        Some(id) => crate::api::quality_profiles::find(state, id)
            .await
            .ok()
            .map(|p| p.rules()),
        None => None,
    };
    // The library's languages, when it offers some, stand for the profile's.
    let rules = rules.map(|mut r| {
        if !title.languages.0.is_empty() {
            r.languages.clear();
        }
        r
    });
    let min_seeders = rules.as_ref().map_or(1, |r| r.min_seeders.max(1));
    let default_runtime = if title.kind == LibraryKind::Movies {
        110
    } else {
        45
    };
    let holds = |r: &Release| match episode {
        None => true,
        Some((season, number)) => {
            r.info.season == Some(season)
                && (r.info.episodes.is_empty() || r.info.episodes.contains(&number))
        }
    };
    let candidates: Vec<Release> = releases
        .into_iter()
        .filter(|r| {
            r.protocol == "torrent"
                && r.download.is_some()
                && r.seeders.unwrap_or(0) >= min_seeders
                && names(title, r)
                && holds(r)
                && super::decide::speaks(&r.info, wanted)
        })
        .collect();
    let judged = crate::api::indexers::judge(
        candidates,
        rules.as_ref(),
        title.runtime.unwrap_or(default_runtime),
    );
    Ok(judged
        .into_iter()
        .filter(|f| f.decision.as_ref().is_none_or(|d| d.accepted))
        .map(|f| Kept {
            quality: f
                .decision
                .map(|d| d.quality)
                .unwrap_or_else(|| super::quality::of(&f.release.info).to_owned()),
            release: f.release,
        })
        .collect())
}

/// The library languages that one of `found` is in (a MULTi release: all of them).
fn languages_of(title: &Due, found: &[Kept]) -> Vec<String> {
    title
        .languages
        .0
        .iter()
        .filter(|l| {
            found
                .iter()
                .any(|k| super::decide::speaks(&k.release.info, std::slice::from_ref(*l)))
        })
        .cloned()
        .collect()
}

/// Records a check of the releases `found` (best first): the best one kept, the languages
/// they're in and the title shown, or the title hidden with its next check further off after
/// each miss (1 day, 7 days, then 30).
async fn record(state: &AppState, title: &Due, found: &[Kept]) -> Result<()> {
    let mut tx = crate::db::begin_write(&state.db).await?;
    match found.first() {
        Some(kept) => {
            let r = &kept.release;
            sqlx::query(
                "UPDATE availability SET state = 'available', release_title = ?, download = ?, info_hash = ?,
                    size = ?, quality = ?, seeders = ?, indexer_id = ?, languages = ?, misses = 0,
                    checked_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
                    next_check_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '+7 days')
                 WHERE item_id = ?",
            )
            .bind(&r.title)
            .bind(&r.download)
            .bind(&r.info_hash)
            .bind(r.size)
            .bind(&kept.quality)
            .bind(r.seeders)
            .bind(r.indexer_id)
            .bind(sqlx::types::Json(languages_of(title, found)))
            .bind(title.item_id)
            .execute(&mut *tx)
            .await?;
        }
        None => {
            let wait = match title.misses {
                0 => "+1 days",
                1 => "+7 days",
                _ => "+30 days",
            };
            sqlx::query(
                "UPDATE availability SET state = 'unavailable', misses = misses + 1,
                    checked_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'),
                    next_check_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?)
                 WHERE item_id = ?",
            )
            .bind(wait)
            .bind(title.item_id)
            .execute(&mut *tx)
            .await?;
        }
    }
    sqlx::query("UPDATE items SET unavailable = ? WHERE id = ?")
        .bind(found.is_empty())
        .bind(title.item_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}
