//! Metadata from online providers: matching, images and settings.

pub mod images;
pub mod musicbrainz;
pub mod palette;
pub mod ratings;
pub mod tmdb;
pub mod tvmaze;

use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{Context, Result, bail};
use serde::de::DeserializeOwned;
use serde_json::json;
use sqlx::SqlitePool;
use tokio::time::Instant;
use tracing::{debug, info, warn};

use crate::auth::NOW;
use crate::events::EventBus;
use crate::library::{ItemKind, parse};

pub const SETTING_TMDB_KEY: &str = "tmdb_api_key";
pub const SETTING_LANGUAGE: &str = "metadata_language";
pub const DEFAULT_LANGUAGE: &str = "en-US";
const BATCH: i64 = 50;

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
}

impl Default for ProviderUrls {
    fn default() -> Self {
        Self {
            tmdb_api: "https://api.themoviedb.org/3".into(),
            tmdb_images: "https://image.tmdb.org/t/p/original".into(),
            tvmaze_api: "https://api.tvmaze.com".into(),
            musicbrainz_api: "https://musicbrainz.org/ws/2".into(),
            cover_art: "https://coverartarchive.org".into(),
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
        })
    }

    /// JSON body of a GET; `None` on 404. A 503 (provider busy) is retried once after 2 s.
    pub async fn json<T: DeserializeOwned>(
        &self,
        request: reqwest::RequestBuilder,
    ) -> Result<Option<T>> {
        let retry = request.try_clone();
        let mut response = request.send().await?;
        if response.status() == reqwest::StatusCode::SERVICE_UNAVAILABLE {
            if let Some(retry) = retry {
                tokio::time::sleep(Duration::from_secs(2)).await;
                response = retry.send().await?;
            }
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

/// TMDB key and language currently configured.
pub struct ProviderSettings {
    pub tmdb_key: Option<String>,
    pub language: String,
}

pub async fn provider_settings(db: &SqlitePool) -> Result<ProviderSettings> {
    Ok(ProviderSettings {
        tmdb_key: setting(db, SETTING_TMDB_KEY).await?,
        language: setting(db, SETTING_LANGUAGE)
            .await?
            .unwrap_or_else(|| DEFAULT_LANGUAGE.into()),
    })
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
}

/// Background worker that matches pending items.
pub struct Agent {
    db: SqlitePool,
    events: EventBus,
    pub http: Http,
    pub images_dir: PathBuf,
    /// (running, rerun requested)
    state: Mutex<(bool, bool)>,
}

impl Agent {
    pub fn new(
        db: SqlitePool,
        events: EventBus,
        urls: ProviderUrls,
        images_dir: PathBuf,
    ) -> Result<Arc<Self>> {
        Ok(Arc::new(Self {
            db,
            events,
            http: Http::new(urls)?,
            images_dir,
            state: Mutex::new((false, false)),
        }))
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
        let mut shows: HashMap<String, Option<tvmaze::ShowMatch>> = HashMap::new();
        let mut processed = 0usize;
        loop {
            let batch: Vec<Work> = sqlx::query_as(
                "SELECT id, library_id, kind, title, year, index_number, parent_id FROM items
                 WHERE (metadata_status = 'pending'
                        OR (metadata_status = 'failed'
                            AND metadata_updated_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 hour')))
                   AND kind IN ('movie', 'show', 'season', 'episode', 'artist', 'album')
                   AND (kind != 'movie' OR ?)
                 ORDER BY CASE kind WHEN 'album' THEN 1 WHEN 'season' THEN 2 WHEN 'episode' THEN 2 ELSE 0 END, id
                 LIMIT ?",
            )
            .bind(settings.tmdb_key.is_some())
            .bind(BATCH)
            .fetch_all(&self.db)
            .await?;
            if batch.is_empty() {
                break;
            }
            let mut libraries = Vec::new();
            for item in &batch {
                if let Err(e) = self.process(item, &settings, &mut shows).await {
                    warn!(
                        item_id = item.id,
                        error = format!("{e:#}"),
                        "metadata lookup failed"
                    );
                    self.set_status(item.id, "failed").await?;
                }
                if !libraries.contains(&item.library_id) {
                    libraries.push(item.library_id);
                }
            }
            processed += batch.len();
            for library_id in libraries {
                self.events
                    .publish("metadata.updated", json!({ "library_id": library_id }));
            }
        }
        if processed > 0 {
            info!(items = processed, "metadata updated");
        }
        if let Some(key) = &settings.tmdb_key {
            self.rate(key, ratings::region(&settings.language)).await?;
        }
        Ok(())
    }

    /// Fetches content ratings for matched movies and shows that don't have one yet.
    /// Failures are retried on the next run; manual ratings are left alone.
    async fn rate(&self, key: &str, region: &str) -> Result<()> {
        sqlx::query("UPDATE items SET rating_status = 'pending' WHERE rating_status = 'failed'")
            .execute(&self.db)
            .await?;
        let mut rated = 0usize;
        loop {
            let batch: Vec<(i64, ItemKind, String)> = sqlx::query_as(
                "SELECT id, kind, external_ids FROM items
                 WHERE rating_status = 'pending' AND metadata_status = 'matched'
                   AND kind IN ('movie', 'show') AND rating_source IS NOT 'manual'
                 ORDER BY id LIMIT ?",
            )
            .bind(BATCH)
            .fetch_all(&self.db)
            .await?;
            if batch.is_empty() {
                break;
            }
            for (id, kind, external_ids) in batch {
                let ids: BTreeMap<String, String> =
                    serde_json::from_str(&external_ids).unwrap_or_default();
                let found = match kind {
                    ItemKind::Movie => match ids.get("tmdb") {
                        Some(tmdb_id) => tmdb::movie_ratings(&self.http, key, tmdb_id).await,
                        None => Ok(Vec::new()),
                    },
                    _ => {
                        tmdb::show_ratings(
                            &self.http,
                            key,
                            ids.get("thetvdb").map(String::as_str),
                            ids.get("imdb").map(String::as_str),
                        )
                        .await
                    }
                };
                let (rating, age, status) = match &found {
                    Ok(found) => match ratings::pick(found, region) {
                        Some((rating, age)) => (Some(rating), Some(age), "done"),
                        None => (None, None, "done"),
                    },
                    Err(e) => {
                        warn!(
                            item_id = id,
                            error = format!("{e:#}"),
                            "rating lookup failed"
                        );
                        (None, None, "failed")
                    }
                };
                sqlx::query(
                    "UPDATE items SET content_rating = coalesce(?1, content_rating),
                        min_age = CASE WHEN ?1 IS NULL THEN min_age ELSE ?2 END,
                        rating_source = CASE WHEN ?1 IS NULL THEN rating_source ELSE 'provider' END,
                        rating_status = ?3
                     WHERE id = ?4 AND rating_source IS NOT 'manual'",
                )
                .bind(rating)
                .bind(age)
                .bind(status)
                .bind(id)
                .execute(&self.db)
                .await?;
                rated += 1;
            }
        }
        if rated > 0 {
            info!(items = rated, "content ratings updated");
        }
        Ok(())
    }

    async fn process(
        &self,
        item: &Work,
        settings: &ProviderSettings,
        shows: &mut HashMap<String, Option<tvmaze::ShowMatch>>,
    ) -> Result<()> {
        match item.kind {
            ItemKind::Movie => {
                let key = settings.tmdb_key.as_deref().context("no TMDB key")?;
                let id =
                    tmdb::search_movie(&self.http, key, &settings.language, &item.title, item.year)
                        .await?;
                match id {
                    Some(id) => {
                        let matched = tmdb::movie(&self.http, key, &settings.language, &id).await?;
                        self.apply(
                            item.id,
                            matched.context("TMDB search result vanished")?,
                            true,
                        )
                        .await
                    }
                    None => self.set_status(item.id, "unmatched").await,
                }
            }
            ItemKind::Show => {
                let (query, year) = show_query(&item.title);
                match tvmaze::search_show(&self.http, &query, year).await? {
                    Some(id) => {
                        let show = tvmaze::show(&self.http, &id)
                            .await?
                            .context("TVmaze search result vanished")?;
                        self.apply_show(item.id, &show).await?;
                        shows.insert(id, Some(show));
                        Ok(())
                    }
                    None => self.set_status(item.id, "unmatched").await,
                }
            }
            ItemKind::Season | ItemKind::Episode => self.process_show_child(item, shows).await,
            ItemKind::Artist => match musicbrainz::search_artist(&self.http, &item.title).await? {
                Some(matched) => self.apply(item.id, matched, true).await,
                None => self.set_status(item.id, "unmatched").await,
            },
            ItemKind::Album => {
                let artist: Option<(String, Option<String>)> =
                    sqlx::query_as("SELECT title, provider_id FROM items WHERE id = ?")
                        .bind(item.parent_id)
                        .fetch_optional(&self.db)
                        .await?;
                let (artist_name, artist_mbid) = artist.unwrap_or_default();
                let matched = musicbrainz::search_album(
                    &self.http,
                    &item.title,
                    &artist_name,
                    artist_mbid.as_deref(),
                )
                .await?;
                match matched {
                    Some(matched) => self.apply(item.id, matched, true).await,
                    None => self.set_status(item.id, "unmatched").await,
                }
            }
            ItemKind::Track | ItemKind::Video => self.set_status(item.id, "none").await,
        }
    }

    async fn process_show_child(
        &self,
        item: &Work,
        shows: &mut HashMap<String, Option<tvmaze::ShowMatch>>,
    ) -> Result<()> {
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
        if !shows.contains_key(&provider_id) {
            let show = tvmaze::show(&self.http, &provider_id).await?;
            shows.insert(provider_id.clone(), show);
        }
        let Some(show) = shows.get(&provider_id).and_then(Option::as_ref) else {
            return self.set_status(item.id, "unmatched").await;
        };
        let matched = match item.kind {
            ItemKind::Season => show.seasons.get(&item.index_number.unwrap_or(-1)).cloned(),
            _ => {
                let season: Option<i64> =
                    sqlx::query_scalar("SELECT index_number FROM items WHERE id = ?")
                        .bind(item.parent_id)
                        .fetch_one(&self.db)
                        .await?;
                show.episodes
                    .get(&(season.unwrap_or(-1), item.index_number.unwrap_or(-1)))
                    .cloned()
            }
        };
        match matched {
            // Seasons keep "Season N"; TVmaze season names are usually empty or redundant.
            Some(matched) => {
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
        let poster = images::download(
            &self.http,
            &self.images_dir,
            item_id,
            "poster",
            matched.poster_url.as_deref(),
        )
        .await?;
        let backdrop = images::download(
            &self.http,
            &self.images_dir,
            item_id,
            "backdrop",
            matched.backdrop_url.as_deref(),
        )
        .await?;
        if let Some(file) = &poster {
            images::prerender(&self.images_dir, item_id, file).await;
        }
        let colors = match &poster {
            Some(file) => {
                let path = self.images_dir.join(item_id.to_string()).join(file);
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
        sqlx::query(&format!(
            "UPDATE items SET
                title = coalesce(?, title), sort_title = coalesce(?, sort_title),
                year = coalesce(?, year), overview = ?, air_date = ?, genres = ?, external_ids = ?,
                poster = ?, backdrop = ?, colors = ?, provider_id = ?, metadata_status = 'matched', metadata_updated_at = {NOW},
                rating_status = CASE WHEN rating_source = 'manual' THEN rating_status ELSE 'pending' END
             WHERE id = ?"
        ))
        .bind(title)
        .bind(title.map(parse::sort_title))
        .bind(matched.year)
        .bind(&matched.overview)
        .bind(&matched.air_date)
        .bind(json!(matched.genres).to_string())
        .bind(json!(matched.external_ids).to_string())
        .bind(poster)
        .bind(backdrop)
        .bind(colors)
        .bind(&matched.provider_id)
        .bind(item_id)
        .execute(&self.db)
        .await?;
        debug!(item_id, title = matched.title, "metadata matched");
        Ok(())
    }

    async fn set_status(&self, item_id: i64, status: &str) -> Result<()> {
        sqlx::query(&format!(
            "UPDATE items SET metadata_status = ?, metadata_updated_at = {NOW} WHERE id = ?"
        ))
        .bind(status)
        .bind(item_id)
        .execute(&self.db)
        .await?;
        Ok(())
    }

    /// Matches an item to an exact provider entry. `Ok(false)` when the provider does not know the id.
    pub async fn match_exact(
        &self,
        item_id: i64,
        kind: ItemKind,
        provider_id: &str,
    ) -> Result<bool> {
        let settings = provider_settings(&self.db).await?;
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
                Some(show) => self.apply_show(item_id, &show).await.map(|()| true),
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
