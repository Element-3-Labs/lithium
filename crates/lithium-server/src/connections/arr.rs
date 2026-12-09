//! Sonarr, Radarr and Lidarr, imported once: their monitored shows, movies and artists are
//! monitored in Lithium when a library has them, or added to the wanted list in the library the
//! admin chose for each. Quality profiles are mapped by name. Nothing is written to them.

use std::collections::{BTreeMap, HashMap};

use anyhow::{Result, anyhow, bail};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use sqlx::types::Json as DbJson;
use utoipa::ToSchema;

use super::{AppKind, Connection, SyncResult, client, placement};
use crate::AppState;
use crate::acquire::monitor::Job;
use crate::api::monitoring::follow_artist;
use crate::api::wanted::{self, Monitoring, monitor_title};
use crate::error::ApiError;

fn api_root(kind: AppKind) -> &'static str {
    if kind == AppKind::Lidarr {
        "/api/v1"
    } else {
        "/api/v3"
    }
}

async fn get<T: DeserializeOwned>(connection: &Connection, path: &str) -> Result<T> {
    let url = format!("{}{}{path}", connection.url, api_root(connection.kind));
    let response = client()
        .get(&url)
        .header("X-Api-Key", &connection.secret)
        .send()
        .await
        .map_err(|e| anyhow!("it can't be reached at {}: {e}", connection.url))?;
    match response.status().as_u16() {
        200..=299 => Ok(response
            .json()
            .await
            .map_err(|e| anyhow!("its answer isn't what Lithium expects: {e}"))?),
        401 | 403 => bail!("it refused the API key"),
        status => bail!("it answered {status}"),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    app_name: Option<String>,
    version: Option<String>,
}

/// The app's name and version, with its key.
pub async fn check(connection: &Connection) -> Result<String> {
    let status: Status = get(connection, "/system/status").await?;
    Ok(format!(
        "{} {}",
        status.app_name.unwrap_or_default(),
        status.version.unwrap_or_default()
    )
    .trim()
    .to_owned())
}

#[derive(Deserialize)]
struct Profile {
    id: i64,
    name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Image {
    cover_type: String,
    remote_url: Option<String>,
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Statistics {
    #[serde(default)]
    episode_file_count: i64,
    #[serde(default)]
    track_file_count: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Season {
    season_number: i64,
    monitored: bool,
}

/// A movie, series or artist as Radarr, Sonarr or Lidarr list them (the fields Lithium reads).
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Record {
    id: i64,
    title: Option<String>,
    artist_name: Option<String>,
    year: Option<i64>,
    monitored: bool,
    quality_profile_id: Option<i64>,
    tmdb_id: Option<i64>,
    tvdb_id: Option<i64>,
    imdb_id: Option<String>,
    foreign_artist_id: Option<String>,
    #[serde(default)]
    has_file: bool,
    #[serde(default)]
    statistics: Option<Statistics>,
    #[serde(default)]
    seasons: Vec<Season>,
    #[serde(default)]
    images: Vec<Image>,
    #[serde(default)]
    genres: Vec<String>,
    /// Radarr: the studio; Sonarr: the network.
    studio: Option<String>,
    network: Option<String>,
    /// Sonarr: `anime`, `daily` or `standard`.
    series_type: Option<String>,
    original_language: Option<Language>,
}

#[derive(Deserialize)]
struct Language {
    name: Option<String>,
}

impl Record {
    /// Its genres and studio or network, as the libraries' titles are compared.
    fn features(&self) -> Vec<String> {
        let mut names = self.genres.clone();
        names.extend(self.studio.clone());
        names.extend(self.network.clone());
        placement::features(&names)
    }

    /// What an AI model reads to choose its library.
    fn facts(&self, title: &str) -> serde_json::Value {
        serde_json::json!({
            "title": title,
            "year": self.year.filter(|y| *y > 0),
            "genres": self.genres,
            "studio_or_network": self.studio.as_ref().or(self.network.as_ref()),
            "original_language": self.original_language.as_ref().and_then(|l| l.name.as_ref()),
            "anime": self.series_type.as_deref() == Some("anime"),
        })
    }
}

/// What importing a title does.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum ImportState {
    /// In a Lithium library: it becomes monitored.
    Monitor,
    /// Already monitored in Lithium: nothing to do.
    Monitored,
    /// No files in the app and in no Lithium library: added to the wanted list.
    Want,
    /// Files in the app but in no Lithium library (add that folder as a library): not imported.
    Elsewhere,
}

/// A monitored title of the app, and what importing it does.
#[derive(Debug, Serialize, ToSchema)]
pub struct ImportRow {
    /// The app's id for it, to import it.
    pub key: i64,
    /// `movie`, `show` or `artist`.
    pub kind: String,
    pub title: String,
    pub year: Option<i64>,
    /// Its poster as the app found it online.
    pub poster: Option<String>,
    pub state: ImportState,
    /// The Lithium item it is (`monitor` and `monitored`).
    pub item_id: Option<i64>,
    /// That item's library.
    pub library_id: Option<i64>,
    /// A wanted title's likeliest library: the one whose titles share most of its genres and studio.
    pub suggested_library_id: Option<i64>,
}

struct Candidate {
    row: ImportRow,
    record: Record,
    /// The item's TVmaze id (shows).
    tvmaze: Option<String>,
}

fn records_path(kind: AppKind) -> &'static str {
    match kind {
        AppKind::Radarr => "/movie",
        AppKind::Sonarr => "/series",
        _ => "/artist",
    }
}

/// An item's id, library and external ids.
type Item = (i64, i64, BTreeMap<String, String>);

/// The Lithium item a record is, matched by its TMDB, TheTVDB or IMDb, or MusicBrainz id (a
/// streaming library's copy doesn't count: it is only streamed).
async fn library_item(state: &AppState, kind: &str, record: &Record) -> Result<Option<Item>> {
    let ids: Vec<(&str, String)> = match kind {
        "movie" => record
            .tmdb_id
            .map(|id| ("tmdb", id.to_string()))
            .into_iter()
            .collect(),
        "show" => record
            .tvdb_id
            .map(|id| ("thetvdb", id.to_string()))
            .into_iter()
            .chain(record.imdb_id.clone().map(|id| ("imdb", id)))
            .collect(),
        _ => record
            .foreign_artist_id
            .clone()
            .map(|id| ("musicbrainz", id))
            .into_iter()
            .collect(),
    };
    for (key, id) in ids {
        let found: Option<(i64, i64, DbJson<_>)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT i.id, i.library_id, i.external_ids FROM items i JOIN libraries l ON l.id = i.library_id WHERE i.kind = ? AND json_extract(i.external_ids, '$.{key}') = ? AND l.source != 'indexers' LIMIT 1"
        )))
        .bind(kind)
        .bind(&id)
        .fetch_optional(&state.db)
        .await?;
        if let Some((item, library, DbJson(external))) = found {
            return Ok(Some((item, library, external)));
        }
    }
    Ok(None)
}

/// Whether Lithium monitors the title: a monitored wanted entry, or a followed artist.
async fn is_monitored(state: &AppState, kind: &str, provider_id: Option<&str>) -> Result<bool> {
    let Some(id) = provider_id else {
        return Ok(false);
    };
    let found: Option<i64> = if kind == "artist" {
        sqlx::query_scalar("SELECT id FROM monitored_artists WHERE mbid = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await?
    } else {
        sqlx::query_scalar("SELECT id FROM wanted WHERE kind = ? AND provider = ? AND provider_id = ? AND monitor != 'none'")
            .bind(kind)
            .bind(wanted::provider(kind))
            .bind(id)
            .fetch_optional(&state.db)
            .await?
    };
    Ok(found.is_some())
}

/// The app's monitored titles, each with what importing it does. Shows not in a library aren't
/// looked up at TVmaze here (that waits for the import), so one already wanted reads `want`.
async fn candidates(state: &AppState, connection: &Connection) -> Result<Vec<Candidate>> {
    let kind = match connection.kind {
        AppKind::Radarr => "movie",
        AppKind::Sonarr => "show",
        AppKind::Lidarr => "artist",
        AppKind::Plex | AppKind::Jellyfin | AppKind::Navidrome => bail!("not an *arr app"),
    };
    let records: Vec<Record> = get(connection, records_path(connection.kind)).await?;
    let libraries = placement::libraries(state, kind)
        .await
        .map_err(|e| anyhow!("{e}"))?;
    let mut out = Vec::new();
    for record in records.into_iter().filter(|r| r.monitored) {
        let item = library_item(state, kind, &record).await?;
        let tvmaze = item
            .as_ref()
            .and_then(|(_, _, ids)| ids.get("tvmaze").cloned());
        let provider_id = match kind {
            "movie" => record.tmdb_id.map(|id| id.to_string()),
            "show" => tvmaze.clone(),
            _ => record.foreign_artist_id.clone(),
        };
        let monitored = is_monitored(state, kind, provider_id.as_deref()).await?;
        let stats = record.statistics.as_ref();
        let has_files = record.has_file
            || stats.is_some_and(|s| s.episode_file_count > 0 || s.track_file_count > 0);
        let state = match (&item, monitored) {
            (_, true) => ImportState::Monitored,
            (Some(_), false) => ImportState::Monitor,
            (None, false) if has_files => ImportState::Elsewhere,
            (None, false) => ImportState::Want,
        };
        let row = ImportRow {
            key: record.id,
            kind: kind.to_owned(),
            title: record
                .title
                .clone()
                .or_else(|| record.artist_name.clone())
                .unwrap_or_default(),
            year: record.year.filter(|y| *y > 0),
            poster: record
                .images
                .iter()
                .find(|i| i.cover_type == "poster")
                .and_then(|i| i.remote_url.clone()),
            state,
            item_id: item.as_ref().map(|(id, _, _)| *id),
            library_id: item.as_ref().map(|(_, library, _)| *library),
            suggested_library_id: (state == ImportState::Want)
                .then(|| placement::best(&libraries, &record.features()))
                .flatten(),
        };
        out.push(Candidate {
            row,
            record,
            tvmaze,
        });
    }
    Ok(out)
}

/// The app's monitored titles and what importing each does.
pub async fn import_list(state: &AppState, connection: &Connection) -> Result<Vec<ImportRow>> {
    Ok(candidates(state, connection)
        .await?
        .into_iter()
        .map(|c| c.row)
        .collect())
}

/// Where an AI model puts a wanted title.
#[derive(Debug, Serialize, ToSchema)]
pub struct Placement {
    pub key: i64,
    pub library_id: i64,
}

/// Asks AI model `model_id` which library each wanted title of the app goes in.
pub async fn place(
    state: &AppState,
    connection: &Connection,
    model_id: i64,
) -> Result<Vec<Placement>, ApiError> {
    let candidates = candidates(state, connection)
        .await
        .map_err(|e| ApiError::BadRequest(format!("{e:#}")))?;
    let titles: Vec<(i64, serde_json::Value)> = candidates
        .iter()
        .filter(|c| c.row.state == ImportState::Want)
        .map(|c| (c.row.key, c.record.facts(&c.row.title)))
        .collect();
    let Some(first) = candidates.first() else {
        return Ok(vec![]);
    };
    let libraries = placement::libraries(state, &first.row.kind).await?;
    if titles.is_empty() || libraries.is_empty() {
        return Ok(vec![]);
    }
    let mut placed: Vec<Placement> = placement::ask(state, model_id, &libraries, &titles)
        .await?
        .into_iter()
        .map(|(key, library_id)| Placement { key, library_id })
        .collect();
    placed.sort_by_key(|p| p.key);
    Ok(placed)
}

/// A title to import: `library_id` is where a wanted one goes.
#[derive(Debug, Deserialize, ToSchema)]
pub struct ImportChoice {
    pub key: i64,
    pub library_id: Option<i64>,
}

/// Imports the chosen titles: those in a library become monitored there, the others are added
/// to the wanted list in their chosen library; `search` looks for them right away (an artist's
/// albums are always searched). Counts `monitored`, `added`, `already`, `skipped`, `unmatched`.
pub async fn import(
    state: &AppState,
    connection: &Connection,
    choices: &[ImportChoice],
    search: bool,
) -> Result<SyncResult, ApiError> {
    let map = |e: anyhow::Error| ApiError::BadRequest(format!("{e:#}"));
    let chosen: HashMap<i64, Option<i64>> = choices.iter().map(|c| (c.key, c.library_id)).collect();
    let candidates: Vec<Candidate> = candidates(state, connection)
        .await
        .map_err(map)?
        .into_iter()
        .filter(|c| chosen.contains_key(&c.row.key))
        .collect();
    // Every wanted title has a library of its kind before anything changes.
    for c in candidates
        .iter()
        .filter(|c| c.row.state == ImportState::Want)
    {
        let library = chosen[&c.row.key]
            .ok_or_else(|| ApiError::BadRequest(format!("choose a library for {}", c.row.title)))?;
        let kind = if c.row.kind == "artist" {
            "album"
        } else {
            &c.row.kind
        };
        wanted::check_library(state, library, kind).await?;
    }
    let profiles: Vec<Profile> = get(connection, "/qualityprofile").await.map_err(map)?;
    let profile_names: HashMap<i64, String> =
        profiles.into_iter().map(|p| (p.id, p.name)).collect();
    let mut result = SyncResult::default();
    for c in candidates {
        let library = match c.row.state {
            ImportState::Monitor => c.row.library_id.expect("an item's library"),
            ImportState::Want => chosen[&c.row.key].expect("checked above"),
            _ => {
                result.count("skipped");
                continue;
            }
        };
        let profile = match c
            .record
            .quality_profile_id
            .and_then(|id| profile_names.get(&id))
        {
            Some(name) => {
                sqlx::query_scalar("SELECT id FROM quality_profiles WHERE lower(name) = lower(?)")
                    .bind(name)
                    .fetch_optional(&state.db)
                    .await?
            }
            None => None,
        };
        let label = match c.row.year {
            Some(year) => format!("{} ({year})", c.row.title),
            None => c.row.title.clone(),
        };
        if c.row.kind == "artist" {
            let Some(mbid) = &c.record.foreign_artist_id else {
                result.unmatched(label);
                continue;
            };
            let followed =
                follow_artist(state, mbid, &c.row.title, library, "all", profile).await?;
            result.count(if followed { "monitored" } else { "already" });
            continue;
        }
        let provider_id = match c.row.kind.as_str() {
            "movie" => c.record.tmdb_id.map(|id| id.to_string()),
            _ => match c.tvmaze {
                Some(id) => Some(id),
                None => {
                    let tvdb = c.record.tvdb_id.map(|id| id.to_string());
                    wanted::show_tvmaze(state, tvdb.as_deref(), c.record.imdb_id.as_deref()).await
                }
            },
        };
        let Some(provider_id) = provider_id else {
            result.unmatched(label);
            continue;
        };
        match monitor_title(state, &c.row.kind, &provider_id, library, profile).await {
            Ok((id, outcome)) => {
                result.count(match outcome {
                    Monitoring::AlreadyMonitored => "already",
                    _ if c.row.state == ImportState::Monitor => "monitored",
                    _ => "added",
                });
                let off: Vec<i64> = c
                    .record
                    .seasons
                    .iter()
                    .filter(|s| !s.monitored)
                    .map(|s| s.season_number)
                    .collect();
                if outcome == Monitoring::Added && !off.is_empty() {
                    sqlx::query("UPDATE wanted_episodes SET monitored = 0 WHERE wanted_id = ? AND season IN (SELECT value FROM json_each(?))")
                        .bind(id)
                        .bind(serde_json::to_string(&off).expect("numbers"))
                        .execute(&state.db)
                        .await?;
                }
                if search && outcome != Monitoring::AlreadyMonitored {
                    state.monitor.request(state, Job::Entry(id));
                }
            }
            Err(ApiError::NotFound | ApiError::BadRequest(_)) => result.unmatched(label),
            Err(e) => return Err(e),
        }
    }
    Ok(result)
}
