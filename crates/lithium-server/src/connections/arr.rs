//! Sonarr, Radarr and Lidarr: their monitored shows (with seasons), movies and albums become
//! Lithium's wanted titles, in the library the admin chose, with quality profiles mapped by name.

use std::collections::HashMap;

use anyhow::{Result, anyhow, bail};
use serde::Deserialize;
use serde::de::DeserializeOwned;

use super::{AppKind, Connection, SyncResult, client};
use crate::AppState;
use crate::acquire::monitor::Job;
use crate::error::ApiError;

/// What an *arr connection does: where its titles go, and whether they're searched when added.
#[derive(Debug, Default, Deserialize)]
pub struct Options {
    /// The Lithium library its titles are added to.
    pub library_id: Option<i64>,
    /// Search new wanted titles right away (off: the *arr app still downloads them).
    #[serde(default)]
    pub search: bool,
}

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
struct Movie {
    title: String,
    year: Option<i64>,
    tmdb_id: Option<i64>,
    monitored: bool,
    quality_profile_id: Option<i64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Season {
    season_number: i64,
    monitored: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Series {
    title: String,
    tvdb_id: Option<i64>,
    imdb_id: Option<String>,
    monitored: bool,
    quality_profile_id: Option<i64>,
    #[serde(default)]
    seasons: Vec<Season>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Artist {
    artist_name: Option<String>,
    quality_profile_id: Option<i64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Album {
    title: String,
    foreign_album_id: Option<String>,
    monitored: bool,
    artist: Option<Artist>,
}

/// One monitored title to add: Lithium's kind and provider id, its *arr profile, its label.
struct Title {
    kind: &'static str,
    provider_id: String,
    profile: Option<i64>,
    label: String,
    /// Shows: seasons the *arr app doesn't monitor.
    unmonitored_seasons: Vec<i64>,
}

/// Adds the app's monitored titles to Lithium's wanted list.
pub async fn sync(state: &AppState, connection: &Connection) -> Result<SyncResult> {
    let options: Options = serde_json::from_value(connection.options.clone()).unwrap_or_default();
    let library_id = options
        .library_id
        .ok_or_else(|| anyhow!("choose the Lithium library its titles go to"))?;
    let profiles: Vec<Profile> = get(connection, "/qualityprofile").await?;
    let profile_names: HashMap<i64, String> =
        profiles.into_iter().map(|p| (p.id, p.name)).collect();
    let mut result = SyncResult::default();
    let titles = monitored(state, connection, &mut result).await?;
    for title in titles {
        let profile = match title.profile.and_then(|id| profile_names.get(&id)) {
            Some(name) => {
                sqlx::query_scalar("SELECT id FROM quality_profiles WHERE lower(name) = lower(?)")
                    .bind(name)
                    .fetch_optional(&state.db)
                    .await?
            }
            None => None,
        };
        match crate::api::wanted::create_entry(
            state,
            title.kind,
            &title.provider_id,
            library_id,
            "all",
            profile,
        )
        .await
        {
            Ok(id) => {
                result.count("added");
                if !title.unmonitored_seasons.is_empty() {
                    let seasons = serde_json::to_string(&title.unmonitored_seasons)?;
                    sqlx::query("UPDATE wanted_episodes SET monitored = 0 WHERE wanted_id = ? AND season IN (SELECT value FROM json_each(?))")
                        .bind(id)
                        .bind(seasons)
                        .execute(&state.db)
                        .await?;
                }
                if options.search {
                    state.monitor.request(state, Job::Entry(id));
                }
            }
            Err(ApiError::Conflict(_)) => result.count("already"),
            Err(ApiError::NotFound | ApiError::BadRequest(_)) => result.unmatched(title.label),
            Err(e) => return Err(anyhow!("{e}")),
        }
    }
    Ok(result)
}

/// The app's monitored titles, as Lithium names them (shows mapped from TheTVDB or IMDb to TVmaze).
async fn monitored(
    state: &AppState,
    connection: &Connection,
    result: &mut SyncResult,
) -> Result<Vec<Title>> {
    let label = |title: &str, year: Option<i64>| {
        year.map_or_else(|| title.to_owned(), |y| format!("{title} ({y})"))
    };
    Ok(match connection.kind {
        AppKind::Radarr => {
            let movies: Vec<Movie> = get(connection, "/movie").await?;
            movies
                .into_iter()
                .filter(|m| m.monitored)
                .filter_map(|m| match m.tmdb_id {
                    Some(id) => Some(Title {
                        kind: "movie",
                        provider_id: id.to_string(),
                        profile: m.quality_profile_id,
                        label: label(&m.title, m.year),
                        unmonitored_seasons: vec![],
                    }),
                    None => {
                        result.unmatched(label(&m.title, m.year));
                        None
                    }
                })
                .collect()
        }
        AppKind::Sonarr => {
            let series: Vec<Series> = get(connection, "/series").await?;
            let mut titles = Vec::new();
            for show in series.into_iter().filter(|s| s.monitored) {
                let http = &state.metadata.http;
                let mut found = None;
                if let Some(tvdb) = show.tvdb_id {
                    found = crate::metadata::tvmaze::lookup(http, "thetvdb", &tvdb.to_string())
                        .await
                        .ok()
                        .flatten();
                }
                if found.is_none()
                    && let Some(imdb) = &show.imdb_id
                {
                    found = crate::metadata::tvmaze::lookup(http, "imdb", imdb)
                        .await
                        .ok()
                        .flatten();
                }
                match found {
                    Some(id) => titles.push(Title {
                        kind: "show",
                        provider_id: id,
                        profile: show.quality_profile_id,
                        label: show.title.clone(),
                        unmonitored_seasons: show
                            .seasons
                            .iter()
                            .filter(|s| !s.monitored)
                            .map(|s| s.season_number)
                            .collect(),
                    }),
                    None => result.unmatched(show.title),
                }
            }
            titles
        }
        AppKind::Lidarr => {
            let albums: Vec<Album> = get(connection, "/album").await?;
            albums
                .into_iter()
                .filter(|a| a.monitored)
                .filter_map(|a| {
                    let artist = a.artist.as_ref().and_then(|x| x.artist_name.clone());
                    let name = artist.map_or_else(
                        || a.title.clone(),
                        |artist| format!("{artist} · {}", a.title),
                    );
                    match a.foreign_album_id {
                        Some(id) => Some(Title {
                            kind: "album",
                            provider_id: id,
                            profile: a.artist.and_then(|x| x.quality_profile_id),
                            label: name,
                            unmonitored_seasons: vec![],
                        }),
                        None => {
                            result.unmatched(name);
                            None
                        }
                    }
                })
                .collect()
        }
        AppKind::Plex => bail!("not an *arr app"),
    })
}
