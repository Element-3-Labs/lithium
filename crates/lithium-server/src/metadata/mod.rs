//! Metadata from online providers: matching, images and settings.

pub mod details;
pub mod images;
pub mod listenbrainz;
pub mod musicbrainz;
pub mod nfo;
pub mod omdb;
pub mod palette;
pub mod ratings;
pub mod scoring;
pub mod storage;
pub mod tmdb;
mod translations;
pub mod tvdb;
pub mod tvmaze;

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{Context, Result, bail};
use futures_util::{StreamExt, TryStreamExt};
use serde::de::DeserializeOwned;
use serde_json::json;
use sqlx::SqlitePool;
use tokio::time::Instant;
use tracing::{debug, info, warn};

use crate::api::edits::unless_locked;
use crate::auth::NOW;
use crate::events::EventBus;
use crate::library::{ItemKind, parse};

pub const SETTING_TMDB_KEY: &str = "tmdb_api_key";
pub const SETTING_LANGUAGE: &str = "metadata_language";
pub const SETTING_TVDB_KEY: &str = "tvdb_api_key";
pub const SETTING_TVDB_PIN: &str = "tvdb_pin";
pub const SETTING_OMDB_KEY: &str = "omdb_api_key";
/// How long OMDb stays paused after refusing the key (daily limit of the free tier).
const OMDB_PAUSE: chrono::TimeDelta = chrono::TimeDelta::hours(24);
/// The score sources OMDb gives: kept across details refreshes, replaced by the OMDb pass.
pub const OMDB_SOURCES: [&str; 3] = ["imdb", "rotten_tomatoes", "metacritic"];
/// Titles OMDb can score (an IMDb id), and those due: never scored by it, or 90 days ago.
pub const OMDB_SCORABLE: &str =
    "kind IN ('movie', 'show') AND metadata_status IN ('matched', 'local')
    AND json_extract(external_ids, '$.imdb') IS NOT NULL";
const OMDB_DUE: &str = "(omdb_checked_at IS NULL
    OR omdb_checked_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-90 days'))";
/// How often a quiet server looks for titles due for OMDb (after a pause, or 90 days on).
const OMDB_WAKE: Duration = Duration::from_secs(60 * 60);
pub const DEFAULT_LANGUAGE: &str = "en-US";
const BATCH: i64 = 50;
/// Items matched at the same time.
const CONCURRENT_ITEMS: usize = 4;

/// Matching order: albums after their artists, seasons and episodes after their shows (the
/// same order as the `ORDER BY` of [`Agent::run`]).
fn wave(kind: ItemKind) -> u8 {
    match kind {
        ItemKind::Album => 1,
        ItemKind::Season | ItemKind::Episode => 2,
        _ => 0,
    }
}

/// Shows fetched in this run, by TVmaze id (`None`: not found).
type Shows = tokio::sync::Mutex<HashMap<String, Option<tvmaze::ShowMatch>>>;

/// Project contact in the User-Agent; MusicBrainz throttles clients without one.
pub const PROJECT_CONTACT: &str = "hello@lithium.stream";

/// Base URLs of the providers (overridden in tests).
#[derive(Debug, Clone)]
pub struct ProviderUrls {
    pub tmdb_api: String,
    pub tmdb_images: String,
    pub tvmaze_api: String,
    pub musicbrainz_api: String,
    pub cover_art: String,
    pub tvdb_api: String,
    pub omdb_api: String,
    pub opensubtitles_api: String,
    pub listenbrainz_api: String,
    pub lrclib_api: String,
    /// Last.fm's API, and the page where people approve Lithium (scrobbling).
    pub lastfm_api: String,
    pub lastfm_auth: String,
    /// Watch histories people link (`crate::tracking`).
    pub trakt_api: String,
    pub simkl_api: String,
    pub letterboxd: String,
    pub radio_browser: String,
    /// Where the sonic analysis model downloads from (`crate::sonic`).
    pub sonic_model: String,
    /// Where local AI models are downloaded from.
    pub hugging_face: String,
}

impl Default for ProviderUrls {
    fn default() -> Self {
        Self {
            // Overridable so test servers (the e2e runner) talk to a stand-in.
            tmdb_api: std::env::var("LITHIUM_TMDB_URL")
                .unwrap_or_else(|_| "https://api.themoviedb.org/3".into()),
            tmdb_images: "https://image.tmdb.org/t/p/original".into(),
            tvmaze_api: "https://api.tvmaze.com".into(),
            tvdb_api: "https://api4.thetvdb.com/v4".into(),
            // Overridable so test servers (the e2e runner) talk to stand-ins.
            musicbrainz_api: std::env::var("LITHIUM_MUSICBRAINZ_URL")
                .unwrap_or_else(|_| "https://musicbrainz.org/ws/2".into()),
            cover_art: std::env::var("LITHIUM_COVER_ART_URL")
                .unwrap_or_else(|_| "https://coverartarchive.org".into()),
            omdb_api: std::env::var("LITHIUM_OMDB_URL")
                .unwrap_or_else(|_| "https://www.omdbapi.com".into()),
            opensubtitles_api: std::env::var("LITHIUM_OPENSUBTITLES_URL")
                .unwrap_or_else(|_| "https://api.opensubtitles.com/api/v1".into()),
            listenbrainz_api: std::env::var("LITHIUM_LISTENBRAINZ_URL")
                .unwrap_or_else(|_| "https://api.listenbrainz.org".into()),
            lastfm_api: std::env::var("LITHIUM_LASTFM_URL")
                .unwrap_or_else(|_| "https://ws.audioscrobbler.com/2.0/".into()),
            lastfm_auth: std::env::var("LITHIUM_LASTFM_AUTH_URL")
                .unwrap_or_else(|_| "https://www.last.fm/api/auth/".into()),
            // Overridable so test servers (the e2e runner) sync with fake ones.
            trakt_api: std::env::var("LITHIUM_TRAKT_URL")
                .unwrap_or_else(|_| "https://api.trakt.tv".into()),
            simkl_api: std::env::var("LITHIUM_SIMKL_URL")
                .unwrap_or_else(|_| "https://api.simkl.com".into()),
            letterboxd: std::env::var("LITHIUM_LETTERBOXD_URL")
                .unwrap_or_else(|_| "https://letterboxd.com".into()),
            // Overridable so test servers (the e2e runner) talk to a fake LRCLIB.
            lrclib_api: std::env::var("LITHIUM_LRCLIB_URL")
                .unwrap_or_else(|_| "https://lrclib.net/api".into()),
            // The station directory: Radio Browser, or any server with its API.
            radio_browser: std::env::var("LITHIUM_RADIO_BROWSER_URL")
                .unwrap_or_else(|_| "https://de1.api.radio-browser.info".into()),
            sonic_model: std::env::var("LITHIUM_SONIC_MODEL_URL")
                .unwrap_or_else(|_| crate::sonic::MODEL_URL.into()),
            // Overridable so test servers (the e2e runner) download from a stand-in.
            hugging_face: std::env::var("LITHIUM_HUGGING_FACE_URL")
                .unwrap_or_else(|_| "https://huggingface.co".into()),
        }
    }
}

/// What a provider knows about one item.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Matched {
    pub provider_id: String,
    pub title: String,
    pub year: Option<i64>,
    pub overview: Option<String>,
    pub air_date: Option<String>,
    pub genres: Vec<String>,
    pub external_ids: BTreeMap<String, String>,
    pub poster_url: Option<String>,
    pub backdrop_url: Option<String>,
    /// For scoring candidates (`scoring`): the title in its own language, how popular it is
    /// (provider scale, compared among one search), and the runtime in minutes when looked up.
    pub original_title: Option<String>,
    pub popularity: f64,
    pub runtime: Option<i64>,
    /// Albums: the credited artist.
    pub artist: Option<String>,
}

/// Spaces out calls to one provider.
pub struct RateLimit {
    interval: Duration,
    next: tokio::sync::Mutex<Instant>,
}

impl RateLimit {
    pub fn per_second(calls: u32) -> Self {
        Self {
            interval: Duration::from_secs(1) / calls,
            next: tokio::sync::Mutex::new(Instant::now()),
        }
    }

    /// Waits until the next call is allowed.
    pub async fn wait(&self) {
        let mut next = self.next.lock().await;
        tokio::time::sleep_until(*next).await;
        *next = Instant::now() + self.interval;
    }
}

/// Shared HTTP access for providers: client, base URLs and rate limits.
pub struct Http {
    pub client: reqwest::Client,
    pub urls: ProviderUrls,
    pub tvmaze_limit: RateLimit,
    pub musicbrainz_limit: RateLimit,
    pub omdb_limit: RateLimit,
}

impl Http {
    pub fn new(urls: ProviderUrls) -> Result<Self> {
        let client = reqwest::Client::builder()
            .user_agent(format!("Lithium/{} ( {PROJECT_CONTACT} )", crate::VERSION))
            .timeout(Duration::from_secs(15))
            .build()?;
        Ok(Self {
            client,
            urls,
            tvmaze_limit: RateLimit::per_second(2),
            musicbrainz_limit: RateLimit::per_second(1),
            omdb_limit: RateLimit::per_second(1),
        })
    }

    /// JSON body of a GET; `None` on 404. A busy provider (503, 429) is retried up to 5 times,
    /// after its `Retry-After` (2 s without one): MusicBrainz sheds many searches this way.
    pub async fn json<T: DeserializeOwned>(
        &self,
        request: reqwest::RequestBuilder,
    ) -> Result<Option<T>> {
        self.json_limited(request, None).await
    }

    /// [`Http::json`] for a rate-limited provider: the first request and every retry wait
    /// their turn, so retries never push the provider past its limit.
    pub async fn json_limited<T: DeserializeOwned>(
        &self,
        request: reqwest::RequestBuilder,
        limit: Option<&RateLimit>,
    ) -> Result<Option<T>> {
        let mut retry = request.try_clone();
        if let Some(limit) = limit {
            limit.wait().await;
        }
        let mut response = request.send().await?;
        for _ in 0..5 {
            let busy = matches!(
                response.status(),
                reqwest::StatusCode::SERVICE_UNAVAILABLE | reqwest::StatusCode::TOO_MANY_REQUESTS
            );
            let Some(request) = retry.take().filter(|_| busy) else {
                break;
            };
            let wait = response
                .headers()
                .get(reqwest::header::RETRY_AFTER)
                .and_then(|v| v.to_str().ok()?.parse::<u64>().ok())
                .unwrap_or(2)
                .min(30);
            tokio::time::sleep(Duration::from_secs(wait)).await;
            if let Some(limit) = limit {
                limit.wait().await;
            }
            retry = request.try_clone();
            response = request.send().await?;
        }
        if response.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(None);
        }
        let url = response.url().path().to_owned();
        let response = response
            .error_for_status()
            .with_context(|| format!("request to {url} failed"))?;
        Ok(Some(response.json().await.with_context(|| {
            format!("unexpected response from {url}")
        })?))
    }
}

// ---- settings ----

/// The metadata worker's jobs on the Jobs page.
pub const JOB_MATCHING: &str = "matching";
pub const JOB_CHECKING: &str = "checking";
pub const JOB_DETAILS: &str = "details";
pub const JOB_ARTWORK: &str = "artwork";
const CANCEL_PAUSE: &[crate::jobs::Control] =
    &[crate::jobs::Control::Cancel, crate::jobs::Control::Pause];
const PAUSE: &[crate::jobs::Control] = &[crate::jobs::Control::Pause];

/// The phase of a metadata run under way.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Phase {
    Matching,
    Details,
    Artwork,
}

/// Items the matching loop takes: pending, or failed an hour ago; movies only with a TMDB key
/// (or an NFO), videos only for a new NFO; none a running scan of its library added. Binds: has a TMDB key, scans (JSON).
const TO_MATCH: &str = "(metadata_status = 'pending'
        OR (metadata_status = 'failed'
            AND metadata_updated_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 hour')))
    AND kind IN ('movie', 'show', 'season', 'episode', 'artist', 'album', 'video')
    AND (kind != 'movie' OR ? OR local_nfo IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM json_each(?) s
        WHERE CAST(s.key AS INTEGER) = items.library_id
          AND CAST(strftime('%s', items.added_at) AS INTEGER) >= s.value)";

/// What a model helping matching is told; the item's facts follow as JSON.
const AI_MATCHING_PROMPT: &str = "You identify films, TV shows and music from the paths of their files in a media \
library. Given the facts as JSON, answer with what the item most likely is, as it is published: its best-known \
title or name, without release tags (resolution, source, codec, group, disc or CD numbers, file extensions). \
When you can't tell, answer with empty strings. Say how sure you are, from 0 (a guess) to 100 (certain).";

/// A file path's last two folders and its name: enough to recognize it, without the person's
/// own folder names.
fn short_path(path: &str) -> String {
    let parts: Vec<&str> = path.split(['/', '\\']).filter(|p| !p.is_empty()).collect();
    parts[parts.len().saturating_sub(3)..].join("/")
}

/// The AI model (its id) that helps matching; none when unset.
pub const SETTING_MATCHING_AI_MODEL: &str = "matching_ai_model";
/// The server model that answers people's assistant when they chose none.
pub const SETTING_ASSISTANT_MODEL: &str = "assistant_default_model";
/// "off" when admins turned the assistant off for everyone.
pub const SETTING_ASSISTANT_ENABLED: &str = "assistant_enabled";

pub async fn setting(db: &SqlitePool, key: &str) -> Result<Option<String>> {
    Ok(
        sqlx::query_scalar("SELECT value FROM settings WHERE key = ?")
            .bind(key)
            .fetch_optional(db)
            .await?,
    )
}

pub async fn set_setting(db: &SqlitePool, key: &str, value: Option<&str>) -> Result<()> {
    match value {
        Some(value) => {
            sqlx::query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
                .bind(key)
                .bind(value)
                .execute(db)
                .await?;
        }
        None => {
            sqlx::query("DELETE FROM settings WHERE key = ?")
                .bind(key)
                .execute(db)
                .await?;
        }
    }
    Ok(())
}

/// Provider keys and language currently configured.
pub struct ProviderSettings {
    pub tmdb_key: Option<String>,
    pub language: String,
    pub tvdb_key: Option<String>,
    pub tvdb_pin: Option<String>,
    pub omdb_key: Option<String>,
}

pub async fn provider_settings(db: &SqlitePool) -> Result<ProviderSettings> {
    Ok(ProviderSettings {
        tmdb_key: setting(db, SETTING_TMDB_KEY).await?,
        tvdb_key: setting(db, SETTING_TVDB_KEY).await?,
        tvdb_pin: setting(db, SETTING_TVDB_PIN).await?,
        omdb_key: setting(db, SETTING_OMDB_KEY).await?,
        language: setting(db, SETTING_LANGUAGE)
            .await?
            .unwrap_or_else(|| DEFAULT_LANGUAGE.into()),
    })
}

// ---- refresh ----

/// How much a refresh fetches.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum RefreshMode {
    /// Search unmatched items again; fetch only what's absent (poster, scores, rating, credits).
    #[default]
    Missing,
    /// Fetch everything again, artwork included. Matches are kept.
    Replace,
}

/// What a refresh covers.
#[derive(Debug, Clone, Copy)]
pub enum RefreshScope {
    /// The item and its seasons and episodes.
    Item(i64),
    Library(i64),
    All,
}

/// Items that have metadata at all.
/// A refresh's sort title: kept while an admin locked it or the title (bound as `?2`).
const SORT_TITLE: &str = "CASE WHEN instr(locked, '\"sort_title\"') > 0 OR instr(locked, '\"title\"') > 0 THEN sort_title ELSE coalesce(?2, sort_title) END";
/// Titles a provider refreshes: not those taking their info from a linked server.
const REFRESHABLE: &str = "kind IN ('movie', 'show', 'season', 'episode', 'artist', 'album') AND metadata_status != 'linked'";

/// Marks items for a refresh and returns how many were queued; the agent does the work.
pub async fn queue_refresh(db: &SqlitePool, scope: RefreshScope, mode: RefreshMode) -> Result<u64> {
    let (scope_sql, id) = match scope {
        RefreshScope::Item(id) => (
            "(id = ?1 OR parent_id = ?1 OR parent_id IN (SELECT id FROM items WHERE parent_id = ?1))",
            id,
        ),
        RefreshScope::Library(id) => ("library_id = ?1", id),
        RefreshScope::All => ("?1 = ?1", 0),
    };
    // Absent pieces, as SQL conditions on the current row.
    let needs_match = "(metadata_status IN ('unmatched', 'failed')
        OR (metadata_status = 'matched' AND poster IS NULL AND kind IN ('movie', 'show', 'artist', 'album')))";
    let needs_details = "(kind IN ('movie', 'show') AND metadata_status = 'matched'
        AND (scores = '[]' OR (content_rating IS NULL AND ?2)
             OR NOT EXISTS (SELECT 1 FROM item_credits c WHERE c.item_id = items.id)))";
    let sql = match mode {
        RefreshMode::Replace => format!(
            "UPDATE items SET metadata_status = 'pending', refresh_mode = 'replace',
                details_status = CASE WHEN kind IN ('movie', 'show') THEN 'pending' ELSE details_status END
             WHERE {scope_sql} AND {REFRESHABLE}"
        ),
        RefreshMode::Missing => format!(
            "UPDATE items SET refresh_mode = 'missing',
                metadata_status = CASE WHEN {needs_match} THEN 'pending' ELSE metadata_status END,
                details_status = CASE WHEN {needs_details} THEN 'pending' ELSE details_status END
             WHERE {scope_sql} AND {REFRESHABLE} AND ({needs_match} OR {needs_details})"
        ),
    };
    Ok(sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(id)
        .execute(db)
        .await?
        .rows_affected())
}

// ---- agent ----

#[derive(sqlx::FromRow)]
struct Work {
    id: i64,
    library_id: i64,
    kind: ItemKind,
    title: String,
    year: Option<i64>,
    index_number: Option<i64>,
    parent_id: Option<i64>,
    provider_id: Option<String>,
    local_nfo: Option<String>,
    /// Queued only to be judged ("Look for wrong matches"): not fetched again.
    match_check: bool,
}

/// Background worker that matches pending items.
pub struct Agent {
    db: SqlitePool,
    events: EventBus,
    jobs: Arc<crate::jobs::Jobs>,
    pub http: Http,
    pub images_dir: PathBuf,
    /// (running, rerun requested)
    state: Mutex<(bool, bool)>,
    tvdb: tvdb::Tvdb,
    /// OMDb is skipped until then after refusing the key.
    omdb_paused_until: Mutex<Option<chrono::DateTime<chrono::Utc>>>,
    /// Images of libraries that don't store artwork.
    remote_images: Mutex<storage::RemoteCache>,
    /// Libraries being scanned, with the scan's start (Unix seconds): items added since may not
    /// have their NFO and artwork yet.
    scanning: Mutex<HashMap<i64, i64>>,
    /// Albums and EPs per artist MusicBrainz id, for the current run.
    artist_albums: tokio::sync::Mutex<HashMap<String, Vec<Matched>>>,
    /// Files next to the media (NFO, artwork), local or on a network share.
    pub shares: Arc<crate::share::Shares>,
    /// AI models this server runs itself.
    pub local_ai: Arc<crate::local_ai::Runner>,
}

impl Agent {
    pub fn new(
        db: SqlitePool,
        events: EventBus,
        jobs: Arc<crate::jobs::Jobs>,
        urls: ProviderUrls,
        images_dir: PathBuf,
        shares: Arc<crate::share::Shares>,
        local_ai: Arc<crate::local_ai::Runner>,
    ) -> Result<Arc<Self>> {
        Ok(Arc::new(Self {
            db,
            jobs,
            shares,
            local_ai,
            events,
            http: Http::new(urls)?,
            images_dir,
            state: Mutex::new((false, false)),
            tvdb: tvdb::Tvdb::default(),
            omdb_paused_until: Mutex::new(None),
            remote_images: Mutex::new(storage::RemoteCache::new(200 * 1024 * 1024)),
            scanning: Mutex::default(),
            artist_albums: tokio::sync::Mutex::new(HashMap::new()),
        }))
    }

    /// Leaves the items a running scan of `library_id` adds alone until it ends (it requests a
    /// run then); the library's other items keep being matched.
    pub fn set_scanning(&self, library_id: i64, scanning: bool) {
        let mut map = self.scanning.lock().expect("scanning lock");
        if scanning {
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |d| d.as_secs() as i64);
            map.insert(library_id, now);
        } else {
            map.remove(&library_id);
        }
    }

    /// Processes pending items soon; during a run, schedules exactly one more.
    pub fn request(self: &Arc<Self>) {
        let mut state = self.state.lock().expect("agent lock");
        if state.0 {
            state.1 = true;
            return;
        }
        *state = (true, false);
        let this = Arc::clone(self);
        tokio::spawn(async move {
            loop {
                if let Err(e) = this.run().await {
                    warn!(error = format!("{e:#}"), "metadata run failed");
                }
                let mut state = this.state.lock().expect("agent lock");
                if state.1 {
                    state.1 = false;
                } else {
                    state.0 = false;
                    return;
                }
            }
        });
    }

    pub fn is_running(&self) -> bool {
        self.state.lock().expect("agent lock").0
    }

    /// Waits until no run is active or scheduled.
    pub async fn wait_idle(&self) {
        while self.is_running() {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }

    async fn run(&self) -> Result<()> {
        let settings = provider_settings(&self.db).await?;
        // Fresh each run, so albums added to MusicBrainz since are found.
        self.artist_albums.lock().await.clear();
        let shows = Shows::default();
        let mut processed = 0usize;
        loop {
            self.jobs.hold(JOB_MATCHING).await;
            self.jobs.hold(JOB_CHECKING).await;
            // Read once, right before the batch: the count below then includes the batch (a scan
            // ending in between would leave its titles uncounted, their job never shown).
            let scanning = self.scanning_now();
            let batch: Vec<Work> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
                "SELECT id, library_id, kind, title, year, index_number, parent_id, provider_id, local_nfo, match_check FROM items
                 WHERE {TO_MATCH}
                 ORDER BY CASE kind WHEN 'album' THEN 1 WHEN 'season' THEN 2 WHEN 'episode' THEN 2 ELSE 0 END, id
                 LIMIT ?"
            )))
            .bind(settings.tmdb_key.is_some())
            .bind(&scanning)
            .bind(BATCH)
            .fetch_all(&self.db)
            .await?;
            let (mut matching, mut checking) = self
                .report(Some(Phase::Matching), &settings, &scanning)
                .await?;
            if batch.is_empty() {
                break;
            }
            // Several at a time: one item's artwork download doesn't hold back the next
            // item's provider request (each provider keeps its own rate limit). In waves by
            // kind (the batch's order), so albums start once their artist is matched, and
            // seasons and episodes once their show is.
            for wave in batch.chunk_by(|a, b| wave(a.kind) == wave(b.kind)) {
                // Collected first: a closure inside the stream trips the `Send` check of
                // the spawned task (rust-lang/rust#102211).
                let jobs: Vec<_> = wave
                    .iter()
                    .map(|item| async {
                        // Before each title, not only each batch: a short queue is one batch.
                        let job = if item.match_check {
                            JOB_CHECKING
                        } else {
                            JOB_MATCHING
                        };
                        self.jobs.hold(job).await;
                        if !self.taken_back(job, item.id).await? {
                            self.process_or_fail(item, &settings, &shows).await?;
                        }
                        anyhow::Ok(item.match_check)
                    })
                    .collect();
                let mut done = futures_util::stream::iter(jobs).buffer_unordered(CONCURRENT_ITEMS);
                // Each title counts as it's done: a batch with a slow AI model takes minutes.
                while let Some(check) = done.try_next().await? {
                    let (id, left) = if check {
                        (JOB_CHECKING, &mut checking)
                    } else {
                        (JOB_MATCHING, &mut matching)
                    };
                    *left = (*left - 1).max(0);
                    self.jobs.step(id, None, *left);
                }
            }
            let mut libraries = Vec::new();
            for item in &batch {
                if !libraries.contains(&item.library_id) {
                    libraries.push(item.library_id);
                }
            }
            processed += batch.len();
            sqlx::query(
                "UPDATE items SET refresh_mode = NULL
                 WHERE refresh_mode IS NOT NULL AND metadata_status != 'pending'
                   AND (details_status != 'pending' OR kind NOT IN ('movie', 'show'))",
            )
            .execute(&self.db)
            .await?;
            self.progress(&libraries).await?;
            for library_id in libraries {
                self.events
                    .publish("metadata.updated", json!({ "library_id": library_id }));
            }
        }
        if processed > 0 {
            info!(items = processed, "metadata updated");
            // Entries from the person's other servers about titles just matched.
            if let Err(e) = crate::sync::apply_pending(&self.db).await {
                warn!(error = %e, "applying waiting sync entries failed");
            }
        }
        self.details(&settings).await?;
        self.artwork_pass().await?;
        self.omdb_pass(&settings).await?;
        self.translations_pass(&settings).await?;
        // What's left waits for the next run (work queued meanwhile made these passes give way).
        self.report(None, &settings, &self.scanning_now()).await?;
        self.finish().await
    }

    /// Tells the Jobs page where each of this worker's jobs stands: the phase under way runs,
    /// the others with work wait behind it, and those with nothing left end.
    /// Returns what's left to match and to check.
    pub(super) async fn report(
        &self,
        phase: Option<Phase>,
        settings: &ProviderSettings,
        scanning: &str,
    ) -> Result<(i64, i64)> {
        let (matching, checking, details, artwork): (i64, i64, i64, i64) = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT coalesce(sum(({TO_MATCH}) AND match_check = 0), 0),
                    coalesce(sum(({TO_MATCH}) AND match_check = 1), 0),
                    coalesce(sum(details_status = 'pending' AND metadata_status IN ('matched', 'local')
                                 AND kind IN ('movie', 'show')), 0),
                    coalesce(sum(artwork_pending != 0), 0)
             FROM items"
        )))
        .bind(settings.tmdb_key.is_some())
        .bind(scanning)
        .bind(settings.tmdb_key.is_some())
        .bind(scanning)
        .fetch_one(&self.db)
        .await?;
        let under_way = match phase {
            Some(Phase::Matching) => "Matching titles",
            Some(Phase::Details) => "Fetching details",
            Some(Phase::Artwork) => "Saving artwork",
            None => "Matching titles",
        };
        for (id, name, left, own, controls) in [
            (
                JOB_MATCHING,
                "Matching titles",
                matching,
                Phase::Matching,
                CANCEL_PAUSE,
            ),
            (
                JOB_CHECKING,
                "Looking for wrong matches",
                checking,
                Phase::Matching,
                CANCEL_PAUSE,
            ),
            (
                JOB_DETAILS,
                "Fetching details",
                details,
                Phase::Details,
                CANCEL_PAUSE,
            ),
            (
                JOB_ARTWORK,
                "Saving artwork",
                artwork,
                Phase::Artwork,
                PAUSE,
            ),
        ] {
            if left == 0 {
                self.jobs.finish(id, "done");
            } else if phase.is_none() && !self.others_waiting() {
                // The run ends and none follows: what's left isn't taken now (it fails, or waits
                // for a key); it shows as ended with items left, not waiting forever.
                self.jobs.finish(id, "incomplete");
            } else if phase == Some(own) {
                self.jobs.start(id, name, left, controls);
            } else {
                self.jobs.wait(id, name, under_way, left, controls);
            }
        }
        Ok((matching, checking))
    }

    /// The libraries still scanning, as JSON for `TO_MATCH`: their new titles wait for the scan's end.
    pub(super) fn scanning_now(&self) -> String {
        json!(*self.scanning.lock().expect("scanning lock")).to_string()
    }

    /// Whether work was queued during this run (an AI run, a scan): the details and artwork
    /// passes give way, and the next run matches it first. Only an outside request counts, so
    /// what these passes queue themselves never holds them up.
    pub(super) fn others_waiting(&self) -> bool {
        self.state.lock().expect("agent lock").1
    }

    /// Fetches details (scores, cast and crew, rating, runtime…) for matched movies and shows.
    /// Failures are retried on the next run; manual ratings are left alone.
    async fn details(&self, settings: &ProviderSettings) -> Result<()> {
        sqlx::query("UPDATE items SET details_status = 'pending' WHERE details_status = 'failed'")
            .execute(&self.db)
            .await?;
        let region = ratings::region(&settings.language);
        let mut done = 0usize;
        loop {
            if self.others_waiting() {
                return Ok(());
            }
            self.report(Some(Phase::Details), settings, &self.scanning_now())
                .await?;
            self.jobs.hold(JOB_DETAILS).await;
            let batch: Vec<DetailsWork> = sqlx::query_as(
                "SELECT id, library_id, kind, external_ids, provider_id, local_nfo FROM items
                 WHERE details_status = 'pending' AND metadata_status IN ('matched', 'local')
                   AND kind IN ('movie', 'show') AND (kind != 'movie' OR ? OR local_nfo IS NOT NULL)
                 ORDER BY id LIMIT ?",
            )
            .bind(settings.tmdb_key.is_some())
            .bind(BATCH)
            .fetch_all(&self.db)
            .await?;
            if batch.is_empty() {
                break;
            }
            let mut libraries = Vec::new();
            for (id, library_id, kind, external_ids, provider_id, local_nfo) in batch {
                let ids: BTreeMap<String, String> =
                    serde_json::from_str(&external_ids).unwrap_or_default();
                let nfo = match local_nfo {
                    Some(path) if !storage::is_ours(&self.db, &self.shares, &path).await => {
                        let fs = crate::share::Blocking::new(&self.shares);
                        tokio::task::spawn_blocking(move || nfo::read(&fs, Path::new(&path)))
                            .await?
                    }
                    _ => None,
                };
                let local = nfo.map(|n| n.details(region)).unwrap_or_default();
                match self
                    .fetch_details(kind, &ids, provider_id.as_deref(), settings, local)
                    .await
                {
                    Ok(details) => self.store_details(id, details, region).await?,
                    Err(e) => {
                        warn!(
                            item_id = id,
                            error = format!("{e:#}"),
                            "details lookup failed"
                        );
                        sqlx::query("UPDATE items SET details_status = 'failed' WHERE id = ?")
                            .bind(id)
                            .execute(&self.db)
                            .await?;
                    }
                }
                if !libraries.contains(&library_id) {
                    libraries.push(library_id);
                }
                done += 1;
            }
            self.progress(&libraries).await?;
            for &library_id in &libraries {
                self.events
                    .publish("metadata.updated", json!({ "library_id": library_id }));
            }
        }
        if done > 0 {
            info!(items = done, "details updated");
        }
        Ok(())
    }

    /// Details from every source that knows the item, best first.
    async fn fetch_details(
        &self,
        kind: ItemKind,
        ids: &BTreeMap<String, String>,
        provider_id: Option<&str>,
        settings: &ProviderSettings,
        local: details::Details,
    ) -> Result<details::Details> {
        let tmdb_key = settings.tmdb_key.as_deref();
        // The NFO comes first: local info wins.
        let mut details = local;
        match kind {
            ItemKind::Movie => {
                if let (Some(key), Some(id)) = (
                    tmdb_key,
                    ids.get("tmdb").map(String::as_str).or(provider_id),
                ) {
                    details.merge(
                        tmdb::movie_details(&self.http, key, &settings.language, id)
                            .await?
                            .unwrap_or_default(),
                    );
                }
            }
            _ => {
                let tvdb_id = ids.get("thetvdb").map(String::as_str);
                if let Some(key) = tmdb_key {
                    let imdb = ids.get("imdb").map(String::as_str);
                    let found =
                        tmdb::show_details(&self.http, key, &settings.language, tvdb_id, imdb)
                            .await?;
                    details.merge(found.unwrap_or_default());
                }
                if let Some(id) = ids.get("tvmaze").map(String::as_str).or(provider_id) {
                    details.merge(
                        tvmaze::show_details(&self.http, id)
                            .await?
                            .unwrap_or_default(),
                    );
                }
                if let (Some(key), Some(id)) = (settings.tvdb_key.as_deref(), tvdb_id) {
                    let found = self
                        .tvdb
                        .show_details(&self.http, key, settings.tvdb_pin.as_deref(), id)
                        .await?;
                    details.merge(found.unwrap_or_default());
                }
            }
        }
        Ok(details)
    }

    /// Stores details and replaces the item's credits, in one transaction.
    async fn store_details(
        &self,
        item_id: i64,
        details: details::Details,
        region: &str,
    ) -> Result<()> {
        let rating = ratings::pick(&details.ratings, region);
        let mut tx = crate::db::begin_write(&self.db).await?;
        // OMDb's scores come from its own pass: a refresh keeps them (the details' own win).
        let stored: String = sqlx::query_scalar("SELECT scores FROM items WHERE id = ?")
            .bind(item_id)
            .fetch_one(&mut *tx)
            .await?;
        let mut scores = details.scores;
        for score in serde_json::from_str::<Vec<details::Score>>(&stored).unwrap_or_default() {
            if OMDB_SOURCES.contains(&score.source.as_str())
                && !scores.iter().any(|s| s.source == score.source)
            {
                scores.push(score);
            }
        }
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE items SET runtime = ?1, tagline = {}, studios = {}, scores = ?4, details_status = 'done', trailer_key = ?8,
                content_rating = CASE WHEN rating_source = 'manual' OR ?5 IS NULL THEN content_rating ELSE ?5 END,
                min_age = CASE WHEN rating_source = 'manual' OR ?5 IS NULL THEN min_age ELSE ?6 END,
                rating_source = CASE WHEN rating_source = 'manual' OR ?5 IS NULL THEN rating_source ELSE 'provider' END
             WHERE id = ?7",
            unless_locked("tagline", "?2"),
            unless_locked("studios", "?3"),
        )))
        .bind(details.runtime)
        .bind(&details.tagline)
        .bind(json!(details.studios).to_string())
        .bind(json!(scores).to_string())
        .bind(rating.map(|(r, _)| r))
        .bind(rating.map(|(_, age)| age))
        .bind(item_id)
        .bind(&details.trailer)
        .execute(&mut *tx)
        .await?;
        sqlx::query("DELETE FROM item_credits WHERE item_id = ?")
            .bind(item_id)
            .execute(&mut *tx)
            .await?;
        for (position, credit) in details.credits.iter().enumerate() {
            let person_id = upsert_person(&mut tx, credit).await?;
            sqlx::query(
                "INSERT OR IGNORE INTO item_credits (item_id, person_id, role, character, position)
                 VALUES (?, ?, ?, ?, ?)",
            )
            .bind(item_id)
            .bind(person_id)
            .bind(credit.role)
            .bind(credit.character.trim())
            .bind(position as i64)
            .execute(&mut *tx)
            .await?;
        }
        crate::api::collections::set_box_set(&mut tx, item_id, details.collection.as_ref()).await?;
        tx.commit().await?;
        self.queue_nfo(item_id).await
    }

    /// Until when OMDb is paused after refusing the key (its daily limit); none when it isn't.
    pub fn omdb_paused_until(&self) -> Option<chrono::DateTime<chrono::Utc>> {
        let until = *self.omdb_paused_until.lock().expect("omdb lock");
        until.filter(|until| *until > chrono::Utc::now())
    }

    /// A new key: OMDb is asked again at once.
    pub fn resume_omdb(&self) {
        *self.omdb_paused_until.lock().expect("omdb lock") = None;
    }

    /// OMDb's scores for an IMDb id (empty when it doesn't know it); `None` while it's paused.
    /// A refusal (the key, or the daily limit) pauses it for 24 hours.
    pub async fn omdb_scores(&self, key: &str, imdb: &str) -> Result<Option<Vec<details::Score>>> {
        if self.omdb_paused_until().is_some() {
            return Ok(None);
        }
        match omdb::scores(&self.http, key, imdb).await {
            Ok(scores) => Ok(Some(scores)),
            Err(e) if e.is::<omdb::Refused>() => {
                warn!(
                    "OMDb refused the key or the daily limit was reached; pausing it for 24 hours"
                );
                *self.omdb_paused_until.lock().expect("omdb lock") =
                    Some(chrono::Utc::now() + OMDB_PAUSE);
                Ok(None)
            }
            Err(e) => Err(e),
        }
    }

    /// Asks OMDb for the scores of titles due (never scored by it first, then those scored 90
    /// days ago), until none is left, OMDb pauses (its daily limit) or other work waits.
    async fn omdb_pass(&self, settings: &ProviderSettings) -> Result<()> {
        let Some(key) = settings.omdb_key.as_deref() else {
            return Ok(());
        };
        let mut done = 0usize;
        'pass: loop {
            if self.others_waiting() {
                break;
            }
            let batch: Vec<(i64, i64, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
                "SELECT id, library_id, json_extract(external_ids, '$.imdb') FROM items
                 WHERE {OMDB_SCORABLE} AND {OMDB_DUE}
                 ORDER BY omdb_checked_at IS NOT NULL, omdb_checked_at, id LIMIT ?"
            )))
            .bind(BATCH)
            .fetch_all(&self.db)
            .await?;
            if batch.is_empty() {
                break;
            }
            let mut libraries = Vec::new();
            for (id, library_id, imdb) in batch {
                let scores = match self.omdb_scores(key, &imdb).await {
                    Ok(Some(scores)) => scores,
                    Ok(None) => break 'pass,
                    Err(e) => {
                        // Left due: the next run asks again (not this one, which would loop).
                        warn!(item_id = id, error = format!("{e:#}"), "OMDb lookup failed");
                        break 'pass;
                    }
                };
                self.store_omdb_scores(id, scores).await?;
                if !libraries.contains(&library_id) {
                    libraries.push(library_id);
                }
                done += 1;
            }
            for library_id in libraries {
                self.events
                    .publish("metadata.updated", json!({ "library_id": library_id }));
            }
        }
        if done > 0 {
            info!(items = done, "OMDb scores updated");
        }
        Ok(())
    }

    /// Replaces an item's OMDb scores (the others stay) and notes when.
    async fn store_omdb_scores(&self, item_id: i64, omdb: Vec<details::Score>) -> Result<()> {
        let mut tx = crate::db::begin_write(&self.db).await?;
        let stored: String = sqlx::query_scalar("SELECT scores FROM items WHERE id = ?")
            .bind(item_id)
            .fetch_one(&mut *tx)
            .await?;
        let mut scores: Vec<details::Score> = serde_json::from_str(&stored).unwrap_or_default();
        scores.retain(|s| !OMDB_SOURCES.contains(&s.source.as_str()));
        scores.extend(omdb);
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE items SET scores = ?, omdb_checked_at = {NOW} WHERE id = ?"
        )))
        .bind(json!(scores).to_string())
        .bind(item_id)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        self.queue_nfo(item_id).await
    }

    /// While the server runs: every hour, a quiet worker looks for titles due for OMDb (after
    /// its daily limit reset, or 90 days on) and runs when there are some.
    pub fn spawn_omdb_wake(self: &Arc<Self>) {
        let this = Arc::clone(self);
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(OMDB_WAKE).await;
                if this.is_running() || this.omdb_paused_until().is_some() {
                    continue;
                }
                let due: Result<bool, sqlx::Error> =
                    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                        "SELECT EXISTS (SELECT 1 FROM items WHERE {OMDB_SCORABLE} AND {OMDB_DUE})
                        AND EXISTS (SELECT 1 FROM settings WHERE key = ?)"
                    )))
                    .bind(SETTING_OMDB_KEY)
                    .fetch_one(&this.db)
                    .await;
                if due.unwrap_or(false) {
                    this.request();
                }
            }
        });
    }

    /// Queues an NFO rewrite after the item's info changed, when its library writes NFOs.
    async fn queue_nfo(&self, item_id: i64) -> Result<()> {
        sqlx::query(
            "UPDATE items SET artwork_pending = CASE WHEN artwork_pending = 1 THEN 1 ELSE 2 END
             WHERE id = ? AND (SELECT write_nfo FROM libraries WHERE id = items.library_id)",
        )
        .bind(item_id)
        .execute(&self.db)
        .await?;
        Ok(())
    }

    /// Ends a run: clears refresh marks and removes people no title credits any more.
    async fn finish(&self) -> Result<()> {
        let libraries: Vec<i64> = sqlx::query_scalar(
            "UPDATE items SET refresh_mode = NULL WHERE refresh_mode IS NOT NULL RETURNING library_id",
        )
        .fetch_all(&self.db)
        .await?;
        let mut libraries = libraries;
        libraries.sort_unstable();
        libraries.dedup();
        self.progress(&libraries).await?;
        let orphans: Vec<i64> = sqlx::query_scalar(
            "DELETE FROM people WHERE NOT EXISTS (SELECT 1 FROM item_credits c WHERE c.person_id = people.id)
             RETURNING id",
        )
        .fetch_all(&self.db)
        .await?;
        for id in orphans {
            let _ = tokio::fs::remove_dir_all(self.people_dir().join(id.to_string())).await;
        }
        Ok(())
    }

    /// Where person photos are cached, one folder per person.
    pub fn people_dir(&self) -> PathBuf {
        self.images_dir.join("people")
    }

    /// Tells clients how many items of each library are still queued for a refresh.
    async fn progress(&self, libraries: &[i64]) -> Result<()> {
        for &library_id in libraries {
            let remaining: i64 = sqlx::query_scalar(
                "SELECT count(*) FROM items WHERE library_id = ? AND refresh_mode IS NOT NULL",
            )
            .bind(library_id)
            .fetch_one(&self.db)
            .await?;
            self.events.publish(
                "metadata.progress",
                json!({ "library_id": library_id, "remaining": remaining }),
            );
        }
        Ok(())
    }

    /// Matches an item (by its NFO's ids when it has one), then lets the NFO's info win.
    /// [`Agent::process`]; a lookup that fails marks the item `failed`.
    /// Whether job `job` was cancelled and title `id` went back as it was, so it's left alone.
    async fn taken_back(&self, job: &str, id: i64) -> Result<bool> {
        if !self.jobs.cancelled(job) {
            return Ok(false);
        }
        let status: Option<String> =
            sqlx::query_scalar("SELECT metadata_status FROM items WHERE id = ?")
                .bind(id)
                .fetch_optional(&self.db)
                .await?;
        Ok(matches!(status.as_deref(), Some("matched" | "unmatched")))
    }

    async fn process_or_fail(
        &self,
        item: &Work,
        settings: &ProviderSettings,
        shows: &Shows,
    ) -> Result<()> {
        if let Err(e) = self.process(item, settings, shows).await {
            warn!(
                item_id = item.id,
                error = format!("{e:#}"),
                "metadata lookup failed"
            );
            self.set_status(item.id, "failed").await?;
        }
        Ok(())
    }

    async fn process(&self, item: &Work, settings: &ProviderSettings, shows: &Shows) -> Result<()> {
        // An NFO Lithium wrote echoes provider data; only the owner's own NFO wins.
        let nfo = match &item.local_nfo {
            Some(path) if !storage::is_ours(&self.db, &self.shares, path).await => {
                let path = PathBuf::from(path);
                {
                    let fs = crate::share::Blocking::new(&self.shares);
                    tokio::task::spawn_blocking(move || nfo::read(&fs, &path)).await?
                }
            }
            _ => None,
        };
        let by_nfo = match (&nfo, &item.provider_id) {
            (Some(nfo), None) => self.provider_id_from_nfo(item.kind, nfo, settings).await?,
            _ => None,
        };
        let matched = match by_nfo {
            Some(id) => self.fetch_by_id(item.id, item.kind, &id, settings).await?,
            None => false,
        };
        // Described by hand and locked, without an id: a search could only find another title.
        let by_hand = item.provider_id.is_none()
            && nfo.as_ref().is_some_and(|n| n.locked && n.ids().is_empty())
            && matches!(
                item.kind,
                ItemKind::Movie | ItemKind::Show | ItemKind::Artist | ItemKind::Album
            );
        if !matched && !by_hand {
            self.match_item(item, settings, shows).await?;
        }
        if let Some(nfo) = &nfo {
            self.apply_nfo(item.id, nfo).await?;
        }
        Ok(())
    }

    /// The provider id an NFO points to: TMDB for movies, TVmaze (via TVDB or IMDb) for shows.
    async fn provider_id_from_nfo(
        &self,
        kind: ItemKind,
        nfo: &nfo::Nfo,
        settings: &ProviderSettings,
    ) -> Result<Option<String>> {
        match kind {
            ItemKind::Movie => {
                let Some(key) = settings.tmdb_key.as_deref() else {
                    return Ok(None);
                };
                if let Some(id) = nfo
                    .tmdb
                    .as_ref()
                    .filter(|id| id.chars().all(|c| c.is_ascii_digit()))
                {
                    return Ok(Some(id.clone()));
                }
                match &nfo.imdb {
                    Some(imdb) => tmdb::find_movie(&self.http, key, &settings.language, imdb).await,
                    None => Ok(None),
                }
            }
            ItemKind::Show => {
                if let Some(id) = nfo
                    .tvmaze
                    .as_ref()
                    .filter(|id| id.chars().all(|c| c.is_ascii_digit()))
                {
                    return Ok(Some(id.clone()));
                }
                for (source, id) in [("thetvdb", &nfo.tvdb), ("imdb", &nfo.imdb)] {
                    if let Some(id) = id
                        && let Some(found) = tvmaze::lookup(&self.http, source, id).await?
                    {
                        return Ok(Some(found));
                    }
                }
                Ok(None)
            }
            ItemKind::Artist | ItemKind::Album => Ok(nfo.musicbrainz.clone()),
            _ => Ok(None),
        }
    }

    /// The NFO's info wins over the provider's. Items no provider knows become `local`.
    async fn apply_nfo(&self, item_id: i64, nfo: &nfo::Nfo) -> Result<()> {
        let ids: serde_json::Map<String, serde_json::Value> = nfo
            .ids()
            .into_iter()
            .map(|(k, v)| (k.to_owned(), json!(v)))
            .collect();
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE items SET title = {}, sort_title = {SORT_TITLE},
                year = {}, overview = {}, air_date = {},
                genres = {},
                tagline = CASE WHEN kind = 'video' THEN {} ELSE tagline END,
                studios = CASE WHEN kind = 'video' THEN {} ELSE studios END,
                external_ids = json_patch(?7, external_ids),
                metadata_status = CASE WHEN metadata_status = 'matched' THEN 'matched' ELSE 'local' END,
                details_status = 'pending', metadata_updated_at = {NOW}
             WHERE id = ?8",
            unless_locked("title", "coalesce(?1, title)"),
            unless_locked("year", "coalesce(?3, year)"),
            unless_locked("overview", "coalesce(?4, overview)"),
            unless_locked("air_date", "coalesce(?5, air_date)"),
            unless_locked("genres", "CASE WHEN ?6 = '[]' THEN genres ELSE ?6 END"),
            // Movies and shows get these with their details; other videos have no such step.
            unless_locked("tagline", "coalesce(?9, tagline)"),
            unless_locked("studios", "CASE WHEN ?10 = '[]' THEN studios ELSE ?10 END"),
        )))
        .bind(&nfo.title)
        .bind(nfo.title.as_deref().map(parse::sort_title))
        .bind(nfo.year)
        .bind(&nfo.plot)
        .bind(&nfo.date)
        .bind(json!(nfo.genres).to_string())
        .bind(serde_json::Value::Object(ids).to_string())
        .bind(item_id)
        .bind(&nfo.tagline)
        .bind(json!(nfo.studios).to_string())
        .execute(&self.db)
        .await?;
        Ok(())
    }

    async fn match_item(
        &self,
        item: &Work,
        settings: &ProviderSettings,
        shows: &Shows,
    ) -> Result<()> {
        let matchable = matches!(
            item.kind,
            ItemKind::Movie | ItemKind::Show | ItemKind::Artist | ItemKind::Album
        );
        // Only to be judged: its info is current, the provider's other candidates are what's needed
        // (one search instead of a fetch and a search).
        if item.match_check
            && matchable
            && let Some(provider_id) = &item.provider_id
        {
            let (wanted, candidates) = self.candidates(item, settings).await?;
            let verdict = scoring::assess(&wanted, &candidates, provider_id);
            self.record(
                item.id,
                verdict.as_ref(),
                &candidates,
                Some(provider_id),
                provider_id,
            )
            .await?;
            sqlx::query(
                "UPDATE items SET metadata_status = 'matched', match_check = 0 WHERE id = ?",
            )
            .bind(item.id)
            .execute(&self.db)
            .await?;
            return Ok(());
        }
        // Matched before: fetch by that id, so refreshing never changes a match. A match never
        // judged yet is weighed against the other candidates once (it may be flagged, not moved).
        if let Some(provider_id) = &item.provider_id
            && matchable
            && self
                .fetch_by_id(item.id, item.kind, provider_id, settings)
                .await?
        {
            let judged: Option<i64> =
                sqlx::query_scalar("SELECT match_confidence FROM items WHERE id = ?")
                    .bind(item.id)
                    .fetch_one(&self.db)
                    .await?;
            // An id from the person's own .nfo file is what they say it is: not second-guessed.
            if judged.is_none() && item.local_nfo.is_none() {
                let (wanted, candidates) = self.candidates(item, settings).await?;
                let verdict = scoring::assess(&wanted, &candidates, provider_id);
                self.record(
                    item.id,
                    verdict.as_ref(),
                    &candidates,
                    Some(provider_id),
                    provider_id,
                )
                .await?;
            }
            return Ok(());
        }
        match item.kind {
            ItemKind::Season | ItemKind::Episode => {
                return self.process_show_child(item, shows).await;
            }
            ItemKind::Track | ItemKind::Video => return self.set_status(item.id, "none").await,
            // Without a key only movies with an NFO get here; they keep the NFO's info.
            ItemKind::Movie if settings.tmdb_key.is_none() => {
                return self.set_status(item.id, "unmatched").await;
            }
            _ => {}
        }
        let (wanted, candidates) = self.candidates(item, settings).await?;
        // `ai`: how sure the model is, when it found the match.
        let (candidates, verdict, ai) = match scoring::pick(&wanted, &candidates) {
            Some(verdict) => (candidates, verdict, None),
            None => match self.ask_ai(item, settings).await? {
                Some((candidates, verdict, sure)) => (candidates, verdict, Some(sure)),
                None => return self.set_status(item.id, "unmatched").await,
            },
        };
        let chosen = &candidates[verdict.pick];
        match item.kind {
            ItemKind::Movie => {
                let key = settings.tmdb_key.as_deref().unwrap_or_default();
                let matched =
                    tmdb::movie(&self.http, key, &settings.language, &chosen.provider_id).await?;
                self.apply(
                    item.id,
                    matched.context("TMDB search result vanished")?,
                    true,
                )
                .await?;
            }
            ItemKind::Show => {
                let show = tvmaze::show(&self.http, &chosen.provider_id)
                    .await?
                    .context("TVmaze search result vanished")?;
                self.apply_show(item.id, &show).await?;
                shows
                    .lock()
                    .await
                    .insert(chosen.provider_id.clone(), Some(show));
            }
            _ => self.apply(item.id, chosen.clone(), true).await?,
        }
        self.record(
            item.id,
            Some(&verdict),
            &candidates,
            item.provider_id.as_deref(),
            &chosen.provider_id,
        )
        .await?;
        // An AI match is as sure as the model says (the search's own doubts stay in its notes).
        sqlx::query("UPDATE items SET ai_confidence = ? WHERE id = ?")
            .bind(ai)
            .bind(item.id)
            .execute(&self.db)
            .await?;
        Ok(())
    }

    /// When a model helps matching and hasn't seen this item yet: what it reads in the item's
    /// file path, searched and scored as usual. A doubtful pick says the model found it. A model
    /// that fails is logged and leaves the item unmatched; it never fails the run.
    async fn ask_ai(
        &self,
        item: &Work,
        settings: &ProviderSettings,
    ) -> Result<Option<(Vec<Matched>, scoring::Verdict, i64)>> {
        let kind = match item.kind {
            ItemKind::Movie => "movie",
            ItemKind::Show => "TV show",
            ItemKind::Artist => "music artist",
            ItemKind::Album => "music album",
            _ => return Ok(None),
        };
        let Some(model_id) = setting(&self.db, SETTING_MATCHING_AI_MODEL)
            .await?
            .and_then(|id| id.parse::<i64>().ok())
        else {
            return Ok(None);
        };
        // Recorded before asking: a model that fails or a restart doesn't make every run ask again.
        let first_time =
            sqlx::query("UPDATE items SET ai_tried = ?1 WHERE id = ?2 AND ai_tried IS NOT ?1")
                .bind(model_id)
                .bind(item.id)
                .execute(&self.db)
                .await?
                .rows_affected()
                > 0;
        if !first_time {
            return Ok(None);
        }
        let model =
            match crate::ai::load(&self.db, &self.shares.secrets, &self.local_ai, model_id).await {
                Ok(Some(model)) => model,
                Ok(None) => return Ok(None),
                Err(e) => {
                    warn!(item = item.id, "AI matching: {e}");
                    return Ok(None);
                }
            };
        let (name, library): (String, String) = sqlx::query_as(
            "SELECT m.name, l.name FROM ai_models m, libraries l WHERE m.id = ? AND l.id = ?",
        )
        .bind(model_id)
        .bind(item.library_id)
        .fetch_one(&self.db)
        .await?;
        // One of its files (an album's or artist's are its tracks'), only its last folders and name.
        let file: Option<String> = sqlx::query_scalar(
            "SELECT f.path FROM media_files f WHERE f.item_id = ?1
                OR f.item_id IN (SELECT c.id FROM items c WHERE c.parent_id = ?1)
                OR f.item_id IN (SELECT e.id FROM items c JOIN items e ON e.parent_id = c.id WHERE c.parent_id = ?1)
             ORDER BY f.path LIMIT 1",
        )
        .bind(item.id)
        .fetch_optional(&self.db)
        .await?;
        let path = file.as_deref().map(short_path).unwrap_or_default();
        let facts = json!({
            "kind": kind,
            "library": library,
            "path": path,
            "read_from_the_file_name": { "title": item.title, "year": item.year },
        });
        let field = |name: &str| json!({ "type": "string", "description": name });
        let confidence = json!({ "type": "integer", "description": "how sure you are, 0 to 100" });
        let (wanted_fields, properties) = match item.kind {
            ItemKind::Movie | ItemKind::Show => (
                vec!["title", "year", "confidence"],
                json!({ "title": field("the title as published"), "year": { "type": ["integer", "null"], "description": "the release or first-air year, null when unsure" }, "confidence": confidence }),
            ),
            ItemKind::Artist => (
                vec!["artist", "confidence"],
                json!({ "artist": field("the artist's name"), "confidence": confidence }),
            ),
            _ => (
                vec!["artist", "album", "confidence"],
                json!({ "artist": field("the album's artist"), "album": field("the album's title"), "confidence": confidence }),
            ),
        };
        let schema = json!({
            "type": "object",
            "properties": properties,
            "required": wanted_fields,
            "additionalProperties": false,
        });
        let answer = match crate::ai::ask(
            &self.http.client,
            &model,
            AI_MATCHING_PROMPT,
            &facts.to_string(),
            &schema,
        )
        .await
        {
            Ok((answer, usage)) => {
                crate::ai::record(&self.db, model_id, usage).await?;
                answer
            }
            Err(e) => {
                warn!(item = item.id, model = %name, "AI matching: {e}");
                return Ok(None);
            }
        };
        let text = |key: &str| {
            answer[key]
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned)
        };
        let year = answer["year"]
            .as_i64()
            .filter(|y| (1800..=2200).contains(y));
        let (title, candidates) = match item.kind {
            ItemKind::Movie => {
                let (Some(title), Some(key)) = (text("title"), settings.tmdb_key.as_deref()) else {
                    return Ok(None);
                };
                let found =
                    tmdb::movie_candidates(&self.http, key, &settings.language, &title, year)
                        .await?;
                (title, found)
            }
            ItemKind::Show => {
                let Some(title) = text("title") else {
                    return Ok(None);
                };
                let found = tvmaze::search_shows(&self.http, &title).await?;
                (title, found)
            }
            ItemKind::Artist => {
                let Some(artist) = text("artist") else {
                    return Ok(None);
                };
                let found = musicbrainz::trusted(
                    musicbrainz::artist_candidates(&self.http, &artist).await?,
                );
                (artist, found)
            }
            _ => {
                let (Some(artist), Some(album)) = (text("artist"), text("album")) else {
                    return Ok(None);
                };
                let found = musicbrainz::trusted(
                    musicbrainz::album_candidates(&self.http, &album, &artist, None).await?,
                );
                (album, found)
            }
        };
        debug!(item = item.id, model = %name, "AI matching: searched {title:?}");
        let wanted = scoring::Wanted {
            title,
            year,
            runtime: None,
        };
        let Some(mut verdict) = scoring::pick(&wanted, &candidates) else {
            return Ok(None);
        };
        if verdict.confidence < 60 || !verdict.notes.is_empty() {
            verdict
                .notes
                .push(format!("Found by AI ({name}) from the file name"));
        }
        // A model that doesn't say is taken as unsure.
        let sure = answer["confidence"].as_i64().unwrap_or(50).clamp(0, 100);
        Ok(Some((candidates, verdict, sure)))
    }

    /// The provider's candidates for an item and what its files say it is. Movies get the
    /// runtime of their three best candidates when the file's length is known.
    async fn candidates(
        &self,
        item: &Work,
        settings: &ProviderSettings,
    ) -> Result<(scoring::Wanted, Vec<Matched>)> {
        let mut wanted = scoring::Wanted {
            title: item.title.clone(),
            year: item.year,
            runtime: None,
        };
        let candidates = match item.kind {
            ItemKind::Movie => {
                let Some(key) = settings.tmdb_key.as_deref() else {
                    return Ok((wanted, Vec::new()));
                };
                // What the file says it is: a match is judged against that, not against itself.
                let path: Option<String> = sqlx::query_scalar(
                    "SELECT path FROM media_files WHERE item_id = ? ORDER BY path LIMIT 1",
                )
                .bind(item.id)
                .fetch_optional(&self.db)
                .await?;
                if let Some(path) = path {
                    let parsed = crate::library::parse::parse_movie(Path::new(&path));
                    wanted.title = parsed.title;
                    wanted.year = parsed.year.or(item.year);
                }
                let mut candidates = tmdb::movie_candidates(
                    &self.http,
                    key,
                    &settings.language,
                    &wanted.title,
                    wanted.year,
                )
                .await?;
                let seconds: Option<f64> = sqlx::query_scalar(
                    "SELECT max(json_extract(probe, '$.duration')) FROM media_files WHERE item_id = ?",
                )
                .bind(item.id)
                .fetch_one(&self.db)
                .await?;
                wanted.runtime = seconds
                    .map(|s| (s / 60.0).round() as i64)
                    .filter(|m| *m > 0);
                if wanted.runtime.is_some() {
                    for index in scoring::ranked(&wanted, &candidates).into_iter().take(3) {
                        let id = candidates[index].provider_id.clone();
                        candidates[index].runtime =
                            tmdb::movie_runtime(&self.http, key, &settings.language, &id).await?;
                    }
                }
                candidates
            }
            ItemKind::Show => {
                let (query, year) = show_query(&item.title);
                wanted.title = query.clone();
                wanted.year = year.or(item.year);
                tvmaze::search_shows(&self.http, &query).await?
            }
            ItemKind::Artist => musicbrainz::tagged_artist(&self.http, &item.title).await?,
            ItemKind::Album => {
                let artist: Option<(String, Option<String>)> =
                    sqlx::query_as("SELECT title, provider_id FROM items WHERE id = ?")
                        .bind(item.parent_id)
                        .fetch_optional(&self.db)
                        .await?;
                let (artist_name, artist_mbid) = artist.unwrap_or_default();
                if let Some(mbid) = &artist_mbid {
                    // One request per artist rather than one search per album.
                    let mut cache = self.artist_albums.lock().await;
                    if !cache.contains_key(mbid) {
                        let albums = musicbrainz::artist_albums(&self.http, mbid).await?;
                        cache.insert(mbid.clone(), albums);
                    }
                    let fitting: Vec<Matched> = cache[mbid]
                        .iter()
                        .filter(|a| scoring::title_fits(&item.title, a))
                        .cloned()
                        .collect();
                    if !fitting.is_empty() {
                        return Ok((wanted, fitting));
                    }
                }
                musicbrainz::trusted(
                    musicbrainz::album_candidates(
                        &self.http,
                        &item.title,
                        &artist_name,
                        artist_mbid.as_deref(),
                    )
                    .await?,
                )
            }
            _ => Vec::new(),
        };
        Ok((wanted, candidates))
    }

    /// Keeps how sure the match `chosen` is. A person's earlier check survives when the match
    /// stays the same.
    async fn record(
        &self,
        item_id: i64,
        verdict: Option<&scoring::Verdict>,
        candidates: &[Matched],
        previous: Option<&str>,
        chosen: &str,
    ) -> Result<()> {
        let alternative = verdict.and_then(|v| v.alternative).map(|i| {
            let c = &candidates[i];
            json!({ "provider_id": c.provider_id, "title": c.title, "year": c.year, "poster_url": c.poster_url })
                .to_string()
        });
        sqlx::query(
            "UPDATE items SET match_confidence = ?, match_notes = ?, match_alternative = ?,
               match_checked = CASE WHEN ? = ? THEN match_checked ELSE 0 END
             WHERE id = ?",
        )
        // Nothing to compare with (the match isn't among the candidates): no verdict, not doubtful.
        .bind(verdict.map_or(100, |v| v.confidence))
        .bind(json!(verdict.map(|v| v.notes.clone()).unwrap_or_default()).to_string())
        .bind(alternative)
        .bind(previous)
        .bind(chosen)
        .bind(item_id)
        .execute(&self.db)
        .await?;
        Ok(())
    }

    async fn process_show_child(&self, item: &Work, shows: &Shows) -> Result<()> {
        let show_id_sql = if item.kind == ItemKind::Season {
            "SELECT s.provider_id, s.metadata_status FROM items s WHERE s.id = ?"
        } else {
            "SELECT s.provider_id, s.metadata_status FROM items se JOIN items s ON s.id = se.parent_id WHERE se.id = ?"
        };
        let (provider_id, status): (Option<String>, String) = sqlx::query_as(show_id_sql)
            .bind(item.parent_id)
            .fetch_one(&self.db)
            .await?;
        let Some(provider_id) = provider_id.filter(|_| status == "matched") else {
            return self
                .set_status(
                    item.id,
                    if status == "failed" {
                        "failed"
                    } else {
                        "unmatched"
                    },
                )
                .await;
        };
        let season: Option<i64> = match item.kind {
            ItemKind::Season => None,
            _ => {
                sqlx::query_scalar("SELECT index_number FROM items WHERE id = ?")
                    .bind(item.parent_id)
                    .fetch_one(&self.db)
                    .await?
            }
        };
        let found = {
            // Held across the fetch, so episodes of one show fetch it once.
            let mut shows = shows.lock().await;
            if !shows.contains_key(&provider_id) {
                let show = tvmaze::show(&self.http, &provider_id).await?;
                shows.insert(provider_id.clone(), show);
            }
            shows
                .get(&provider_id)
                .and_then(Option::as_ref)
                .map(|show| match item.kind {
                    ItemKind::Season => show.seasons.get(&item.index_number.unwrap_or(-1)).cloned(),
                    _ => show
                        .episodes
                        .get(&(season.unwrap_or(-1), item.index_number.unwrap_or(-1)))
                        .cloned(),
                })
        };
        let Some(matched) = found else {
            return self.set_status(item.id, "unmatched").await;
        };
        match matched {
            // Seasons keep "Season N"; TVmaze season names are usually empty or redundant.
            Some(mut matched) => {
                // An episode's picture is a frame of its own video (see `api::items`).
                if item.kind == ItemKind::Episode {
                    matched.poster_url = None;
                    matched.backdrop_url = None;
                }
                self.apply(item.id, matched, item.kind == ItemKind::Episode)
                    .await
            }
            None => self.set_status(item.id, "unmatched").await,
        }
    }

    /// Applies a show match to the show and resets its seasons and episodes so they follow.
    pub async fn apply_show(&self, item_id: i64, show: &tvmaze::ShowMatch) -> Result<()> {
        self.apply(item_id, show.show.clone(), true).await?;
        sqlx::query(
            "UPDATE items SET metadata_status = 'pending'
             WHERE parent_id = ? OR parent_id IN (SELECT id FROM items WHERE parent_id = ?)",
        )
        .bind(item_id)
        .bind(item_id)
        .execute(&self.db)
        .await?;
        Ok(())
    }

    /// Stores a match: fields, images and status `matched`.
    pub async fn apply(&self, item_id: i64, matched: Matched, use_title: bool) -> Result<()> {
        // Stored per the library's settings; the owner's own artwork wins and is never touched.
        let poster = self
            .store_artwork(
                item_id,
                "poster",
                storage::Source::Download(matched.poster_url.as_deref()),
            )
            .await?;
        self.store_artwork(
            item_id,
            "backdrop",
            storage::Source::Download(matched.backdrop_url.as_deref()),
        )
        .await?;
        let colors = match poster {
            Some(path) => {
                match tokio::task::spawn_blocking(move || palette::from_file(&path)).await? {
                    Ok(palette) => Some(serde_json::to_string(&palette)?),
                    Err(e) => {
                        warn!(
                            item_id,
                            error = format!("{e:#}"),
                            "cannot read artwork palette"
                        );
                        None
                    }
                }
            }
            None => None,
        };
        let title = Some(matched.title.trim()).filter(|t| use_title && !t.is_empty());
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE items SET
                title = {}, sort_title = {SORT_TITLE},
                year = {}, overview = {}, air_date = {}, external_ids = ?7,
                -- A match without genres keeps those the item has (an album's from its songs' tags);
                -- music without them gets MusicBrainz's from a full lookup (`library::genres`).
                genres = {},
                mb_genres_pending = CASE WHEN kind IN ('artist', 'album') AND ?6 = '[]' AND instr(locked, '\"genres\"') = 0 THEN 1 ELSE 0 END,
                poster_remote = ?8, backdrop_remote = ?9,
                colors = CASE WHEN ?10 IS NOT NULL THEN ?10 WHEN local_poster IS NOT NULL THEN colors END,
                provider_id = ?11, metadata_status = 'matched', metadata_updated_at = {NOW},
                details_status = 'pending'
             WHERE id = ?12",
            unless_locked("title", "coalesce(?1, title)"),
            unless_locked("year", "coalesce(?3, year)"),
            unless_locked("overview", "?4"),
            unless_locked("air_date", "?5"),
            unless_locked("genres", "CASE WHEN ?6 = '[]' THEN genres ELSE ?6 END"),
        )))
        .bind(title)
        .bind(title.map(parse::sort_title))
        .bind(matched.year)
        .bind(&matched.overview)
        .bind(&matched.air_date)
        .bind(json!(matched.genres).to_string())
        .bind(json!(matched.external_ids).to_string())
        .bind(&matched.poster_url)
        .bind(&matched.backdrop_url)
        .bind(colors)
        .bind(&matched.provider_id)
        .bind(item_id)
        .execute(&self.db)
        .await?;
        debug!(item_id, title = matched.title, "metadata matched");
        // An artist tagged with a guest ("Pentatonix & Lang Lang") joins the artist it matched.
        let library: Option<i64> = sqlx::query_scalar(
            "SELECT library_id FROM items WHERE id = ? AND kind = 'artist' AND parent_id IS NULL",
        )
        .bind(item_id)
        .fetch_optional(&self.db)
        .await?;
        if let Some(library) = library {
            let mut tx = crate::db::begin_write(&self.db).await?;
            crate::library::merge::same_artists(&mut tx, library).await?;
            tx.commit().await?;
        }
        if !sqlx::query_scalar::<_, bool>("SELECT EXISTS (SELECT 1 FROM items WHERE id = ?)")
            .bind(item_id)
            .fetch_one(&self.db)
            .await?
        {
            return Ok(());
        }
        self.queue_nfo(item_id).await
    }

    async fn set_status(&self, item_id: i64, status: &str) -> Result<()> {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE items SET metadata_status = ?, metadata_updated_at = {NOW} WHERE id = ?"
        )))
        .bind(status)
        .bind(item_id)
        .execute(&self.db)
        .await?;
        Ok(())
    }

    /// Provider entries for item `item_id` searched as `query` (and `year`), best first, for
    /// picking by hand. `None` for movies without a TMDB key.
    pub async fn candidates_for(
        &self,
        item_id: i64,
        kind: ItemKind,
        query: &str,
        year: Option<i64>,
    ) -> Result<Option<Vec<Matched>>> {
        let settings = provider_settings(&self.db).await?;
        let candidates = match kind {
            ItemKind::Movie => {
                let Some(key) = settings.tmdb_key.as_deref() else {
                    return Ok(None);
                };
                tmdb::movie_candidates(&self.http, key, &settings.language, query, year).await?
            }
            ItemKind::Show => tvmaze::search_shows(&self.http, query).await?,
            // By hand, every MusicBrainz result is offered, not only the ones it trusts.
            ItemKind::Artist => musicbrainz::artist_candidates(&self.http, query).await?,
            ItemKind::Album => {
                let artist: Option<(String, Option<String>)> = sqlx::query_as(
                    "SELECT a.title, a.provider_id FROM items i JOIN items a ON a.id = i.parent_id WHERE i.id = ?",
                )
                .bind(item_id)
                .fetch_optional(&self.db)
                .await?;
                let (name, mbid) = artist.unwrap_or_default();
                musicbrainz::album_candidates(&self.http, query, &name, mbid.as_deref()).await?
            }
            _ => Vec::new(),
        };
        let wanted = scoring::Wanted {
            title: query.to_owned(),
            year,
            runtime: None,
        };
        let order = scoring::ranked(&wanted, &candidates);
        let mut candidates: Vec<Option<Matched>> = candidates.into_iter().map(Some).collect();
        Ok(Some(
            order
                .into_iter()
                .filter_map(|i| candidates[i].take())
                .collect(),
        ))
    }

    /// Saves the item's current match next to its media, so it outlives this database: the ids
    /// go into the owner's own NFO (only those elements change), or into an NFO Lithium writes
    /// (the full one when the library writes NFOs, else a small ids-only one). Returns the NFO
    /// path, or `None` when only this server keeps it (no folder, read-only, or not XML).
    pub async fn save_fix(&self, item_id: i64) -> Result<Option<String>> {
        // kind, title, year, external ids, provider id, NFO, library writes NFOs, library.
        #[allow(clippy::type_complexity)]
        let row: Option<(ItemKind, String, Option<i64>, String, Option<String>, Option<String>, bool, i64)> =
            sqlx::query_as(
                "SELECT i.kind, i.title, i.year, i.external_ids, i.provider_id, i.local_nfo, l.write_nfo, l.id
                 FROM items i JOIN libraries l ON l.id = i.library_id WHERE i.id = ?",
            )
            .bind(item_id)
            .fetch_optional(&self.db)
            .await?;
        let Some((kind, title, year, external_ids, provider_id, local_nfo, write_nfo, library_id)) =
            row
        else {
            return Ok(None);
        };
        let root = match kind {
            ItemKind::Movie => "movie",
            ItemKind::Show => "tvshow",
            ItemKind::Artist => "artist",
            ItemKind::Album => "album",
            _ => return Ok(None),
        };
        let ids = fix_ids(kind, &external_ids, provider_id.as_deref());
        if ids.is_empty() {
            return Ok(None);
        }
        let saved = match local_nfo {
            // The owner's NFO: only its ids change.
            Some(path) if !storage::is_ours(&self.db, &self.shares, &path).await => {
                let written: std::io::Result<bool> = async {
                    let text = self.shares.read(&path, nfo::MAX_SIZE).await?;
                    let Some(updated) = nfo::set_ids(&String::from_utf8_lossy(&text), &ids) else {
                        return Ok(false);
                    };
                    // To a temporary name, then renamed over the owner's file.
                    self.shares.write(&path, updated.as_bytes()).await?;
                    Ok(true)
                }
                .await;
                match written {
                    Ok(true) => Some(path),
                    Ok(false) => None,
                    Err(e) => {
                        warn!(item_id, path, error = %e, "fixed match not saved in the NFO");
                        None
                    }
                }
            }
            // None yet, or Lithium's own: write the small one now; a library writing NFOs
            // replaces it with the full one (which carries the same ids).
            _ => match crate::library::artwork::targets(&self.db, item_id)
                .await?
                .nfo
            {
                Some(target) => {
                    let xml = nfo::ids_nfo(root, &title, year, &ids);
                    match crate::library::artwork::write_ours(
                        &self.db,
                        &self.shares,
                        &target,
                        library_id,
                        item_id,
                        "nfo",
                        xml.as_bytes(),
                    )
                    .await
                    {
                        Ok(true) => {
                            let path = target.to_string_lossy().into_owned();
                            sqlx::query("UPDATE items SET local_nfo = ? WHERE id = ?")
                                .bind(&path)
                                .bind(item_id)
                                .execute(&self.db)
                                .await?;
                            if write_nfo {
                                self.queue_nfo(item_id).await?;
                            }
                            Some(path)
                        }
                        Ok(false) => None,
                        Err(e) => {
                            warn!(item_id, path = %target.display(), error = format!("{e:#}"), "fixed match not saved in an NFO");
                            None
                        }
                    }
                }
                None => None,
            },
        };
        sqlx::query("UPDATE items SET match_saved_to = ? WHERE id = ?")
            .bind(&saved)
            .bind(item_id)
            .execute(&self.db)
            .await?;
        Ok(saved)
    }

    /// Matches an item to an exact provider entry. `Ok(false)` when the provider does not know the id.
    pub async fn match_exact(
        &self,
        item_id: i64,
        kind: ItemKind,
        provider_id: &str,
    ) -> Result<bool> {
        let settings = provider_settings(&self.db).await?;
        if !self
            .fetch_by_id(item_id, kind, provider_id, &settings)
            .await?
        {
            return Ok(false);
        }
        // Chosen by a person: certain, and checked.
        sqlx::query(
            "UPDATE items SET match_confidence = 100, match_notes = '[]', match_alternative = NULL,
               match_checked = 1, ai_confidence = NULL WHERE id = ?",
        )
        .bind(item_id)
        .execute(&self.db)
        .await?;
        // Entries from the person's other servers about the title just matched.
        if let Err(e) = crate::sync::apply_pending(&self.db).await {
            warn!(error = %e, "applying waiting sync entries failed");
        }
        Ok(true)
    }

    /// Applies the provider's record `provider_id` to the item; `false` when the provider
    /// doesn't know that id.
    async fn fetch_by_id(
        &self,
        item_id: i64,
        kind: ItemKind,
        provider_id: &str,
        settings: &ProviderSettings,
    ) -> Result<bool> {
        match kind {
            ItemKind::Movie => {
                let Some(key) = settings.tmdb_key.as_deref() else {
                    bail!("no TMDB key is configured")
                };
                match tmdb::movie(&self.http, key, &settings.language, provider_id).await? {
                    Some(matched) => self.apply(item_id, matched, true).await.map(|()| true),
                    None => Ok(false),
                }
            }
            ItemKind::Show => match tvmaze::show(&self.http, provider_id).await? {
                Some(show) => {
                    // A streaming library has no files to list its episodes: the provider does.
                    if crate::acquire::catalog::is_streaming(&self.db, item_id).await? {
                        crate::acquire::catalog::sync_episodes(&self.db, item_id, &show).await?;
                    }
                    self.apply_show(item_id, &show).await.map(|()| true)
                }
                None => Ok(false),
            },
            ItemKind::Artist | ItemKind::Album => {
                let found = if kind == ItemKind::Artist {
                    musicbrainz::artist(&self.http, provider_id).await?
                } else {
                    musicbrainz::album(&self.http, provider_id).await?
                };
                match found {
                    Some(matched) => self.apply(item_id, matched, true).await.map(|()| true),
                    None => Ok(false),
                }
            }
            _ => bail!("items of this kind cannot be matched"),
        }
    }
}

/// The ids that pin down a match, for its NFO: the provider's own id first (TMDB for movies,
/// TVmaze for shows, MusicBrainz for music), then the others the item has.
fn fix_ids(kind: ItemKind, external_ids: &str, provider_id: Option<&str>) -> Vec<(String, String)> {
    let known: BTreeMap<String, String> = serde_json::from_str(external_ids).unwrap_or_default();
    let main = match kind {
        ItemKind::Movie => "tmdb",
        ItemKind::Show => "tvmaze",
        _ => "musicbrainz",
    };
    let mut ids = Vec::new();
    if let Some(id) = provider_id
        .map(str::to_owned)
        .or_else(|| known.get(main).cloned())
    {
        ids.push((main.to_owned(), id));
    }
    for key in ["tmdb", "imdb", "thetvdb", "tvmaze"] {
        if key != main
            && let Some(value) = known.get(key)
        {
            ids.push((key.to_owned(), value.clone()));
        }
    }
    ids
}

/// Splits "Doctor Who (2005)" into ("Doctor Who", Some(2005)); other parentheses are dropped from the query.
fn show_query(title: &str) -> (String, Option<i64>) {
    let Some(open) = title.rfind('(') else {
        return (title.to_owned(), None);
    };
    let inner = title[open + 1..].trim_end_matches(')').trim();
    let year = inner
        .parse::<i64>()
        .ok()
        .filter(|y| (1900..=2100).contains(y));
    (title[..open].trim().to_owned(), year)
}

/// Removes HTML tags and decodes the few entities providers use.
pub fn strip_html(html: &str) -> String {
    let mut text = String::with_capacity(html.len());
    let mut in_tag = false;
    for c in html.chars() {
        match c {
            '<' => in_tag = true,
            '>' => in_tag = false,
            c if !in_tag => text.push(c),
            _ => {}
        }
    }
    text.replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ")
        .trim()
        .to_owned()
}

/// A details job: (item, library, kind, external ids, provider id, NFO path).
type DetailsWork = (i64, i64, ItemKind, String, Option<String>, Option<String>);

/// Finds the person by any provider id (adding ids it lacked), else creates them.
async fn upsert_person(tx: &mut sqlx::SqliteConnection, credit: &details::Credit) -> Result<i64> {
    let ids = &credit.ids;
    let name = credit.name.trim();
    let existing: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM people WHERE tmdb_id = ?1 OR tvmaze_id = ?2 OR tvdb_id = ?3 OR imdb_id = ?4
         ORDER BY id LIMIT 1",
    )
    .bind(&ids.tmdb)
    .bind(&ids.tvmaze)
    .bind(&ids.tvdb)
    .bind(&ids.imdb)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some(id) = existing {
        // OR IGNORE: an id already owned by another row (two records of one person) stays there.
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE OR IGNORE people SET name = ?1, sort_name = ?2,
                tmdb_id = coalesce(tmdb_id, ?3), tvmaze_id = coalesce(tvmaze_id, ?4),
                tvdb_id = coalesce(tvdb_id, ?5), imdb_id = coalesce(imdb_id, ?6),
                photo = CASE WHEN ?7 IS NOT NULL AND ?7 IS NOT photo_source THEN NULL ELSE photo END,
                photo_source = coalesce(?7, photo_source), updated_at = {NOW}
             WHERE id = ?8"
        )))
        .bind(name)
        .bind(parse::sort_title(name))
        .bind(&ids.tmdb)
        .bind(&ids.tvmaze)
        .bind(&ids.tvdb)
        .bind(&ids.imdb)
        .bind(&credit.photo_url)
        .bind(id)
        .execute(&mut *tx)
        .await?;
        return Ok(id);
    }
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO people (name, sort_name, photo_source, tmdb_id, tvmaze_id, tvdb_id, imdb_id, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, {NOW}) RETURNING id"
    )))
    .bind(name)
    .bind(parse::sort_title(name))
    .bind(&credit.photo_url)
    .bind(&ids.tmdb)
    .bind(&ids.tvmaze)
    .bind(&ids.tvdb)
    .bind(&ids.imdb)
    .fetch_one(&mut *tx)
    .await?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn show_queries() {
        assert_eq!(
            show_query("Doctor Who (2005)"),
            ("Doctor Who".into(), Some(2005))
        );
        assert_eq!(show_query("The Office (US)"), ("The Office".into(), None));
        assert_eq!(show_query("Fargo"), ("Fargo".into(), None));
    }

    #[test]
    fn html_is_stripped() {
        assert_eq!(
            strip_html("<p>Walter &amp; <b>Jesse</b> cook.</p>"),
            "Walter & Jesse cook."
        );
    }

    #[tokio::test]
    async fn retries_wait_for_the_rate_limit() {
        let arrivals = std::sync::Arc::new(std::sync::Mutex::new(Vec::<Instant>::new()));
        let seen = arrivals.clone();
        let app = axum::Router::new().route(
            "/",
            axum::routing::get(move || {
                let seen = seen.clone();
                async move {
                    let mut seen = seen.lock().unwrap();
                    seen.push(Instant::now());
                    if seen.len() <= 2 {
                        (
                            reqwest::StatusCode::SERVICE_UNAVAILABLE,
                            [(reqwest::header::RETRY_AFTER, "0")],
                            "{}",
                        )
                    } else {
                        (
                            reqwest::StatusCode::OK,
                            [(reqwest::header::RETRY_AFTER, "0")],
                            "{}",
                        )
                    }
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await });

        let http = Http::new(ProviderUrls::default()).unwrap();
        let limit = RateLimit::per_second(1);
        let body: Option<serde_json::Value> = http
            .json_limited(http.client.get(&url), Some(&limit))
            .await
            .unwrap();
        assert!(body.is_some());
        let arrivals = arrivals.lock().unwrap();
        assert_eq!(arrivals.len(), 3);
        for pair in arrivals.windows(2) {
            let gap = pair[1] - pair[0];
            assert!(gap >= Duration::from_millis(950), "{gap:?}");
        }
    }

    #[tokio::test(start_paused = true)]
    async fn rate_limit_spaces_calls() {
        let limit = RateLimit::per_second(1);
        let start = Instant::now();
        for _ in 0..3 {
            limit.wait().await;
        }
        assert!(
            start.elapsed() >= Duration::from_secs(2),
            "{:?}",
            start.elapsed()
        );
        assert!(start.elapsed() < Duration::from_millis(2100));
    }
}
