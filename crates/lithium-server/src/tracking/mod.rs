//! Watch histories people link. Trakt and Simkl: approved with a device code, then watched
//! titles, ratings and the watchlist go both ways (the watchlist is Later here). Letterboxd has
//! no public write API: its diary is read from the member's RSS feed, and its CSV export is
//! imported and Lithium's watched films exported in its import format (`letterboxd`).
//!
//! A sync takes everything the service has and adds what's missing here, then sends what changed
//! here since the last sync and the service lacks. Nothing is removed on either side.

pub mod letterboxd;
pub mod simkl;
pub mod trakt;

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::Duration;

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tracing::warn;
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::NOW;
use crate::connections::matching::normal;

/// Wakes the syncer: someone finished something (it also runs every 15 minutes).
static WAKE: tokio::sync::Notify = tokio::sync::Notify::const_new();
/// People whose watched titles changed since the syncer last looked.
static CHANGED: Mutex<Option<HashSet<i64>>> = Mutex::new(None);

const EVERY: Duration = Duration::from_secs(15 * 60);

/// A watch history a person can link.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum Service {
    Trakt,
    Simkl,
    Letterboxd,
}

impl Service {
    pub fn key(self) -> &'static str {
        match self {
            Service::Trakt => "trakt",
            Service::Simkl => "simkl",
            Service::Letterboxd => "letterboxd",
        }
    }

    pub fn parse(key: &str) -> Option<Self> {
        match key {
            "trakt" => Some(Service::Trakt),
            "simkl" => Some(Service::Simkl),
            "letterboxd" => Some(Service::Letterboxd),
            _ => None,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Service::Trakt => "Trakt",
            Service::Simkl => "Simkl",
            Service::Letterboxd => "Letterboxd",
        }
    }
}

/// A device code the person approves on the service's site.
#[derive(Debug, Serialize, ToSchema)]
pub struct DeviceCode {
    /// Link with this once approved.
    pub device_code: String,
    /// The code to type at `url`.
    pub user_code: String,
    pub url: String,
    /// Seconds between tries to link.
    pub interval: i64,
    /// Seconds the code lasts.
    pub expires_in: i64,
}

/// A movie or show as a service names it: its ids, else its title and year.
#[derive(Debug, Clone, Default, PartialEq, Eq, Hash)]
pub struct Ids {
    pub tmdb: Option<String>,
    pub imdb: Option<String>,
    pub tvdb: Option<String>,
    pub title: Option<String>,
    pub year: Option<i64>,
}

/// An id as text, whether the service sent a number or a string.
fn id_text(value: &Value) -> Option<String> {
    match value {
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

impl Ids {
    /// From `{title, year, ids: {tmdb, imdb, tvdb}}`, as Trakt and Simkl send a movie or show.
    pub fn from_json(v: &Value) -> Self {
        Self {
            tmdb: id_text(&v["ids"]["tmdb"]),
            imdb: id_text(&v["ids"]["imdb"]),
            tvdb: id_text(&v["ids"]["tvdb"]),
            title: v["title"].as_str().map(str::to_owned),
            year: v["year"].as_i64(),
        }
    }

    /// `{ids: {…}}` for a request; numeric ids as numbers.
    fn to_json(&self) -> Value {
        let mut ids = serde_json::Map::new();
        for (key, value) in [
            ("tmdb", &self.tmdb),
            ("imdb", &self.imdb),
            ("tvdb", &self.tvdb),
        ] {
            if let Some(value) = value {
                let value = value
                    .parse::<i64>()
                    .map_or_else(|_| json!(value), |n| json!(n));
                ids.insert(key.into(), value);
            }
        }
        let mut out = json!({ "ids": ids });
        if let Some(title) = &self.title {
            out["title"] = json!(title);
        }
        if let Some(year) = self.year {
            out["year"] = json!(year);
        }
        out
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Ref {
    Movie(Ids),
    Show(Ids),
    /// A show's episode: season, then episode number.
    Episode(Ids, i64, i64),
}

/// What a service holds for the person.
#[derive(Debug, Default)]
pub struct Remote {
    /// With when it was (last) watched.
    pub watched: Vec<(Ref, Option<String>)>,
    /// Rating out of 10, with when it was given.
    pub ratings: Vec<(Ref, f64, Option<String>)>,
    /// With when it was listed.
    pub watchlist: Vec<(Ref, Option<String>)>,
}

/// What to send to a service.
#[derive(Debug, Default)]
pub struct Outgoing {
    pub history: Vec<(Ref, String)>,
    pub ratings: Vec<(Ref, f64)>,
    pub watchlist: Vec<Ref>,
}

impl Outgoing {
    pub fn count(&self) -> usize {
        self.history.len() + self.ratings.len() + self.watchlist.len()
    }
}

/// `{movies: […], shows: [{…, seasons: [{number, episodes: [{number, …}]}]}]}` for `refs`, each
/// with its own extra fields (`watched_at`, `rating`, a list): the shape Trakt and Simkl share.
pub fn grouped<'a>(refs: impl IntoIterator<Item = (&'a Ref, Value)>) -> Value {
    let mut movies = Vec::new();
    let mut shows: Vec<(Ids, Value)> = Vec::new();
    let show = |shows: &mut Vec<(Ids, Value)>, ids: &Ids| -> usize {
        if let Some(i) = shows.iter().position(|(s, _)| s == ids) {
            return i;
        }
        shows.push((ids.clone(), ids.to_json()));
        shows.len() - 1
    };
    let merge = |target: &mut Value, extra: Value| {
        if let (Some(t), Value::Object(extra)) = (target.as_object_mut(), extra) {
            t.extend(extra);
        }
    };
    for (r, extra) in refs {
        match r {
            Ref::Movie(ids) => {
                let mut m = ids.to_json();
                merge(&mut m, extra);
                movies.push(m);
            }
            Ref::Show(ids) => {
                let i = show(&mut shows, ids);
                merge(&mut shows[i].1, extra);
            }
            Ref::Episode(ids, season, number) => {
                let i = show(&mut shows, ids);
                let seasons = shows[i].1["seasons"].as_array_mut().map(std::mem::take);
                let mut seasons = seasons.unwrap_or_default();
                let at = match seasons.iter().position(|s| s["number"] == *season) {
                    Some(at) => at,
                    None => {
                        seasons.push(json!({ "number": season, "episodes": [] }));
                        seasons.len() - 1
                    }
                };
                let mut episode = json!({ "number": number });
                merge(&mut episode, extra);
                if let Some(episodes) = seasons[at]["episodes"].as_array_mut() {
                    episodes.push(episode);
                }
                shows[i].1["seasons"] = json!(seasons);
            }
        }
    }
    json!({ "movies": movies, "shows": shows.into_iter().map(|(_, v)| v).collect::<Vec<_>>() })
}

/// A service's time (RFC 3339, any precision) as stored here: `YYYY-MM-DDTHH:MM:SSZ`.
pub fn iso(text: &str) -> Option<String> {
    let at = chrono::DateTime::parse_from_rfc3339(text)
        .map(|t| t.with_timezone(&chrono::Utc))
        .or_else(|_| {
            chrono::NaiveDate::parse_from_str(text, "%Y-%m-%d")
                .map(|d| d.and_hms_opt(12, 0, 0).unwrap_or_default().and_utc())
        })
        .ok()?;
    Some(at.format("%Y-%m-%dT%H:%M:%SZ").to_string())
}

/// The library's movies, shows and episodes, found by a service's ids or names, and named back.
#[derive(Default)]
pub struct Index {
    by_id: HashMap<(&'static str, &'static str, String), i64>,
    by_title: HashMap<(&'static str, String, i64), i64>,
    episodes: HashMap<(i64, i64, i64), i64>,
    /// Each item as a service names it.
    refs: HashMap<i64, Ref>,
}

impl Index {
    pub async fn load(state: &AppState) -> Result<Self> {
        let mut index = Self::default();
        let rows: Vec<(i64, String, String, Option<i64>, String)> = sqlx::query_as(
            "SELECT id, kind, title, year, coalesce(external_ids, '{}') FROM items WHERE kind IN ('movie', 'show')",
        )
        .fetch_all(&state.db)
        .await?;
        let mut shows = HashMap::new();
        for (id, kind, title, year, ids) in rows {
            let kind = if kind == "movie" { "movie" } else { "show" };
            let ids: HashMap<String, Value> = serde_json::from_str(&ids).unwrap_or_default();
            let get = |key: &str| ids.get(key).and_then(id_text);
            let named = Ids {
                tmdb: get("tmdb"),
                imdb: get("imdb"),
                tvdb: get("thetvdb"),
                title: Some(title.clone()),
                year,
            };
            for (provider, value) in [
                ("tmdb", &named.tmdb),
                ("imdb", &named.imdb),
                ("tvdb", &named.tvdb),
            ] {
                if let Some(value) = value {
                    index.by_id.insert((kind, provider, value.clone()), id);
                }
            }
            if let Some(year) = year {
                index
                    .by_title
                    .entry((kind, normal(&title), year))
                    .or_insert(id);
            }
            if kind == "show" {
                shows.insert(id, named.clone());
                index.refs.insert(id, Ref::Show(named));
            } else {
                index.refs.insert(id, Ref::Movie(named));
            }
        }
        let episodes: Vec<(i64, i64, i64, i64)> = sqlx::query_as(
            "SELECT e.id, s.parent_id, s.index_number, e.index_number FROM items e JOIN items s ON s.id = e.parent_id
             WHERE e.kind = 'episode' AND s.kind = 'season' AND s.index_number IS NOT NULL AND e.index_number IS NOT NULL",
        )
        .fetch_all(&state.db)
        .await?;
        for (id, show, season, number) in episodes {
            index.episodes.insert((show, season, number), id);
            if let Some(ids) = shows.get(&show) {
                index
                    .refs
                    .insert(id, Ref::Episode(ids.clone(), season, number));
            }
        }
        Ok(index)
    }

    fn named(&self, kind: &'static str, ids: &Ids) -> Option<i64> {
        [
            ("tmdb", &ids.tmdb),
            ("imdb", &ids.imdb),
            ("tvdb", &ids.tvdb),
        ]
        .into_iter()
        .find_map(|(provider, value)| self.by_id.get(&(kind, provider, value.clone()?)).copied())
        .or_else(|| {
            let title = normal(ids.title.as_deref()?);
            self.by_title.get(&(kind, title, ids.year?)).copied()
        })
    }

    /// The item here a service's title is.
    pub fn find(&self, r: &Ref) -> Option<i64> {
        match r {
            Ref::Movie(ids) => self.named("movie", ids),
            Ref::Show(ids) => self.named("show", ids),
            Ref::Episode(ids, season, number) => {
                let show = self.named("show", ids)?;
                self.episodes.get(&(show, *season, *number)).copied()
            }
        }
    }

    /// Item `id` as a service names it (none for what isn't a movie, show or episode).
    pub fn name(&self, id: i64) -> Option<&Ref> {
        self.refs.get(&id)
    }
}

/// What a sync did.
#[derive(Debug, Default, PartialEq)]
pub struct Synced {
    /// Watched titles, ratings and Later entries it added here.
    pub added: i64,
    /// Those it sent there.
    pub sent: i64,
}

/// Adds what `remote` has and the person lacks here: watched titles, ratings (a newer one
/// replaces), and the watchlist into Later (only entries listed since `since`, so a title taken
/// out of Later doesn't come back every time).
pub async fn apply(
    state: &AppState,
    user: i64,
    index: &Index,
    remote: &Remote,
    since: Option<&str>,
) -> Result<i64> {
    let mut added = 0;
    for (r, at) in &remote.watched {
        let Some(item) = index.find(r) else { continue };
        added += sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT INTO user_item_state (user_id, item_id, watched, play_count, last_played_at)
             VALUES (?1, ?2, 1, 1, coalesce(?3, {NOW}))
             ON CONFLICT (user_id, item_id) DO UPDATE SET watched = 1, position = 0,
                play_count = max(play_count, 1), last_played_at = coalesce(last_played_at, excluded.last_played_at)
             WHERE watched = 0"
        )))
        .bind(user)
        .bind(item)
        .bind(at)
        .execute(&state.db)
        .await?
        .rows_affected() as i64;
    }
    for (r, rating, at) in &remote.ratings {
        let Some(item) = index.find(r) else { continue };
        added += sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT INTO user_ratings (user_id, item_id, rating, rated_at) VALUES (?1, ?2, ?3, coalesce(?4, {NOW}))
             ON CONFLICT (user_id, item_id) DO UPDATE SET rating = excluded.rating, rated_at = excluded.rated_at
             WHERE ?4 IS NOT NULL AND ?4 > user_ratings.rated_at AND user_ratings.rating != excluded.rating"
        )))
        .bind(user)
        .bind(item)
        .bind(rating.clamp(0.0, 10.0))
        .bind(at)
        .execute(&state.db)
        .await?
        .rows_affected() as i64;
    }
    let listed: Vec<i64> = remote
        .watchlist
        .iter()
        .filter(|(_, at)| match (since, at) {
            (None, _) => true,
            (Some(since), Some(at)) => at.as_str() > since,
            (Some(_), None) => false,
        })
        .filter_map(|(r, _)| index.find(r))
        .collect();
    if !listed.is_empty() {
        let later = crate::api::playlists::builtin_id(state, user, "later")
            .await
            .map_err(|e| anyhow::anyhow!("{e:?}"))?;
        added += crate::api::playlists::append(state, later, user, listed.into_iter())
            .await
            .map_err(|e| anyhow::anyhow!("{e:?}"))?;
    }
    Ok(added)
}

/// What changed here since `since` (everything on the first sync) that `remote` lacks.
pub async fn outgoing(
    state: &AppState,
    user: i64,
    index: &Index,
    remote: &Remote,
    since: Option<&str>,
    watchlist: bool,
) -> Result<Outgoing> {
    let found = |list: &mut dyn Iterator<Item = &Ref>| -> HashSet<i64> {
        list.filter_map(|r| index.find(r)).collect()
    };
    let watched = found(&mut remote.watched.iter().map(|(r, _)| r));
    let rated: HashMap<i64, f64> = remote
        .ratings
        .iter()
        .filter_map(|(r, rating, _)| Some((index.find(r)?, *rating)))
        .collect();
    let listed = found(&mut remote.watchlist.iter().map(|(r, _)| r));
    let mut out = Outgoing::default();

    // shortcut: titles marked watched without being played have no date and aren't sent; give
    // `set_watched` a date of its own if people ask for them.
    let plays: Vec<(i64, String)> = sqlx::query_as(
        "SELECT item_id, last_played_at FROM user_item_state
         WHERE user_id = ?1 AND watched = 1 AND last_played_at IS NOT NULL AND (?2 IS NULL OR last_played_at >= ?2)",
    )
    .bind(user)
    .bind(since)
    .fetch_all(&state.db)
    .await?;
    for (item, at) in plays {
        match index.name(item) {
            Some(r @ (Ref::Movie(_) | Ref::Episode(..))) if !watched.contains(&item) => {
                out.history.push((r.clone(), at));
            }
            _ => {}
        }
    }
    let ratings: Vec<(i64, f64)> = sqlx::query_as(
        "SELECT item_id, rating FROM user_ratings WHERE user_id = ?1 AND (?2 IS NULL OR rated_at >= ?2)",
    )
    .bind(user)
    .bind(since)
    .fetch_all(&state.db)
    .await?;
    for (item, rating) in ratings {
        // The services take whole ratings from 1 to 10.
        let rating = rating.round().clamp(1.0, 10.0);
        match index.name(item) {
            Some(r @ (Ref::Movie(_) | Ref::Show(_))) if rated.get(&item) != Some(&rating) => {
                out.ratings.push((r.clone(), rating));
            }
            _ => {}
        }
    }
    if watchlist {
        let later: Vec<i64> = sqlx::query_scalar(
            "SELECT e.item_id FROM playlist_items e JOIN playlists p ON p.id = e.playlist_id
             WHERE p.owner_id = ?1 AND p.kind = 'later' AND (?2 IS NULL OR e.added_at >= ?2)",
        )
        .bind(user)
        .bind(since)
        .fetch_all(&state.db)
        .await?;
        for item in later {
            match index.name(item) {
                Some(r @ (Ref::Movie(_) | Ref::Show(_))) if !listed.contains(&item) => {
                    out.watchlist.push(r.clone());
                }
                _ => {}
            }
        }
    }
    Ok(out)
}

/// The server's app accounts at Trakt and Simkl, which an admin enters (else the environment's).
pub async fn keys(state: &AppState, service: Service) -> Result<Option<(String, String)>> {
    let pick = async |setting: &str, env: &str| -> Result<Option<String>> {
        Ok(crate::metadata::setting(&state.db, setting)
            .await?
            .or_else(|| std::env::var(env).ok())
            .filter(|v| !v.trim().is_empty()))
    };
    Ok(match service {
        Service::Trakt => pick(trakt::SETTING_ID, "LITHIUM_TRAKT_ID")
            .await?
            .zip(pick(trakt::SETTING_SECRET, "LITHIUM_TRAKT_SECRET").await?),
        // Simkl's device codes need only the client id.
        Service::Simkl => pick(simkl::SETTING_ID, "LITHIUM_SIMKL_ID")
            .await?
            .map(|id| (id, String::new())),
        Service::Letterboxd => Some((String::new(), String::new())),
    })
}

/// Syncs `user`'s link to `service` now, and records how it went.
pub async fn sync(state: &AppState, user: i64, service: Service) -> Result<Synced> {
    let result = sync_inner(state, user, service).await;
    let (added, sent, error) = match &result {
        Ok(s) => (Some(s.added), Some(s.sent), None),
        Err(e) => (None, None, Some(format!("{e:#}"))),
    };
    sqlx::query(
        "UPDATE user_trackers SET last_error = ?3, sync_added = coalesce(?4, sync_added),
            sync_sent = coalesce(?5, sync_sent)
         WHERE user_id = ?1 AND kind = ?2",
    )
    .bind(user)
    .bind(service.key())
    .bind(error)
    .bind(added)
    .bind(sent)
    .execute(&state.db)
    .await?;
    result
}

async fn sync_inner(state: &AppState, user: i64, service: Service) -> Result<Synced> {
    let (name, sealed, since): (String, String, Option<String>) = sqlx::query_as(
        "SELECT name, secret, synced_at FROM user_trackers WHERE user_id = ? AND kind = ?",
    )
    .bind(user)
    .bind(service.key())
    .fetch_optional(&state.db)
    .await?
    .context("not linked")?;
    let started: String = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT {NOW}")))
        .fetch_one(&state.db)
        .await?;
    let http = &state.metadata.http;
    let index = Index::load(state).await?;
    let since = since.as_deref();
    let synced = match service {
        Service::Letterboxd => {
            let remote = letterboxd::diary(http, &name).await?;
            Synced {
                added: apply(state, user, &index, &remote, since).await?,
                sent: 0,
            }
        }
        Service::Trakt | Service::Simkl => {
            let (id, secret) = keys(state, service)
                .await?
                .context("an admin removed this service's app key")?;
            let opened = state
                .shares
                .secrets
                .open(&sealed)
                .context("the saved sign-in can't be read; link it again")?;
            let token = match service {
                Service::Trakt => {
                    let session = trakt::fresh(http, &id, &secret, &opened).await?;
                    if session.1 {
                        save_secret(state, user, service, &session.0.to_string()).await?;
                    }
                    session.0.access
                }
                _ => opened,
            };
            let remote = match service {
                Service::Trakt => trakt::pull(http, &id, &token).await?,
                _ => simkl::pull(http, &id, &token).await?,
            };
            let added = apply(state, user, &index, &remote, since).await?;
            let out = outgoing(state, user, &index, &remote, since, true).await?;
            match service {
                Service::Trakt => trakt::push(http, &id, &token, &out).await?,
                _ => simkl::push(http, &id, &token, &out).await?,
            }
            Synced {
                added,
                sent: out.count() as i64,
            }
        }
    };
    sqlx::query("UPDATE user_trackers SET synced_at = ? WHERE user_id = ? AND kind = ?")
        .bind(&started)
        .bind(user)
        .bind(service.key())
        .execute(&state.db)
        .await?;
    Ok(synced)
}

async fn save_secret(state: &AppState, user: i64, service: Service, secret: &str) -> Result<()> {
    let sealed = state.shares.secrets.seal(secret)?;
    sqlx::query("UPDATE user_trackers SET secret = ? WHERE user_id = ? AND kind = ?")
        .bind(sealed)
        .bind(user)
        .bind(service.key())
        .execute(&state.db)
        .await?;
    Ok(())
}

/// `user` finished watching something: their linked services hear of it within a minute.
pub(crate) fn watched(user: i64) {
    CHANGED
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get_or_insert_default()
        .insert(user);
    WAKE.notify_one();
}

async fn sync_links(state: &AppState, only: Option<&HashSet<i64>>) -> Result<()> {
    let links: Vec<(i64, String)> =
        sqlx::query_as("SELECT user_id, kind FROM user_trackers WHERE enabled = 1")
            .fetch_all(&state.db)
            .await?;
    for (user, kind) in links {
        let Some(service) = Service::parse(&kind) else {
            continue;
        };
        if only.is_some_and(|only| !only.contains(&user)) {
            continue;
        }
        if let Err(e) = sync(state, user, service).await {
            warn!(
                service = kind,
                user,
                error = format!("{e:#}"),
                "watch history not synced"
            );
        }
    }
    Ok(())
}

/// Starts the syncer: every link every 15 minutes, and a person's links shortly after they
/// finish something.
pub fn spawn(state: AppState) {
    tokio::spawn(async move {
        let mut next = tokio::time::Instant::now() + Duration::from_secs(60);
        loop {
            tokio::select! {
                _ = WAKE.notified() => {
                    // Several episodes finished in a row are sent together.
                    tokio::time::sleep(Duration::from_secs(20)).await;
                    let changed = CHANGED.lock().unwrap_or_else(|e| e.into_inner()).take();
                    if let Some(changed) = changed {
                        let _ = sync_links(&state, Some(&changed)).await;
                    }
                }
                _ = tokio::time::sleep_until(next) => {
                    let _ = sync_links(&state, None).await;
                    next = tokio::time::Instant::now() + EVERY;
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn show(tmdb: &str) -> Ids {
        Ids {
            tmdb: Some(tmdb.into()),
            ..Ids::default()
        }
    }

    #[test]
    fn groups_episodes_under_their_show_and_season() {
        let refs = [
            Ref::Episode(show("1"), 1, 1),
            Ref::Episode(show("1"), 1, 2),
            Ref::Episode(show("1"), 2, 1),
            Ref::Movie(Ids {
                imdb: Some("tt1".into()),
                ..Ids::default()
            }),
        ];
        let body = grouped(refs.iter().map(|r| (r, json!({ "watched_at": "x" }))));
        assert_eq!(
            body["movies"],
            json!([{ "ids": { "imdb": "tt1" }, "watched_at": "x" }])
        );
        assert_eq!(
            body["shows"],
            json!([{ "ids": { "tmdb": 1 }, "seasons": [
                { "number": 1, "episodes": [{ "number": 1, "watched_at": "x" }, { "number": 2, "watched_at": "x" }] },
                { "number": 2, "episodes": [{ "number": 1, "watched_at": "x" }] },
            ] }])
        );
    }

    #[test]
    fn times_as_stored() {
        assert_eq!(
            iso("2024-03-01T10:20:30.000Z").as_deref(),
            Some("2024-03-01T10:20:30Z")
        );
        assert_eq!(
            iso("2024-03-01T12:20:30+02:00").as_deref(),
            Some("2024-03-01T10:20:30Z")
        );
        assert_eq!(iso("2024-03-01").as_deref(), Some("2024-03-01T12:00:00Z"));
        assert_eq!(iso("yesterday"), None);
    }

    #[test]
    fn ids_as_sent() {
        let ids = Ids::from_json(
            &json!({ "title": "Heat", "year": 1995, "ids": { "tmdb": "949", "imdb": "tt0113277", "slug": "heat" } }),
        );
        assert_eq!(ids.tmdb.as_deref(), Some("949"));
        assert_eq!(
            ids.to_json(),
            json!({ "ids": { "tmdb": 949, "imdb": "tt0113277" }, "title": "Heat", "year": 1995 })
        );
    }
}
