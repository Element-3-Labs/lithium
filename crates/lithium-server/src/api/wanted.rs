//! Wanted movies, shows and albums (admins): add from TMDB, TVmaze or MusicBrainz, monitor, search.

use std::collections::BTreeMap;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::acquire::decide::{self, Existing};
use crate::acquire::indexer::SearchQuery;
use crate::acquire::monitor::{
    self, Job, Status, TargetStatus, WANTED_COLUMNS, WANTED_FROM, Wanted, WantedDownload,
};
use crate::acquire::quality;
use crate::acquire::torrents::Download;
use crate::api::indexers::{FoundRelease, search_all};
use crate::api::session::is_unique_violation;
use crate::auth::Admin;
use crate::auth::NOW;
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};
use crate::metadata::{musicbrainz, provider_settings, tmdb, tvmaze};

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct DiscoverQuery {
    /// `movie` (TMDB), `show` (TVmaze), `album` or `artist` (MusicBrainz).
    pub kind: String,
    pub q: String,
}

/// A movie, show or album found at the provider.
#[derive(Debug, Serialize, ToSchema)]
pub struct Discovered {
    pub provider_id: String,
    pub title: String,
    /// Albums: the artist.
    pub artist: Option<String>,
    pub year: Option<i64>,
    pub overview: Option<String>,
    pub poster_url: Option<String>,
    /// Set when it is already on the wanted list (an artist: already monitored, the monitored artist's id).
    pub wanted_id: Option<i64>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct WantedEntry {
    pub id: i64,
    pub library_id: i64,
    /// `movie`, `show` or `album`.
    pub kind: String,
    pub provider_id: String,
    pub title: String,
    /// Albums: the artist.
    pub artist: Option<String>,
    pub year: Option<i64>,
    pub poster_url: Option<String>,
    pub external_ids: BTreeMap<String, String>,
    /// Its own profile; null uses the library's.
    pub quality_profile_id: Option<i64>,
    /// The profile that applies.
    pub profile_id: Option<i64>,
    /// `all`, `future` (shows) or `none`.
    pub monitor: String,
    pub added_at: String,
    /// The movie's or album's status; for a show, the most pressing among aired, monitored episodes.
    pub status: Status,
    /// The movie's or album's quality in the library.
    pub quality: Option<String>,
    /// Its library's name.
    pub library_name: Option<String>,
    /// While `downloading`: where the download is (a show: an episode's, a failed import first).
    pub download: Option<WantedDownload>,
    /// Aired, monitored episodes not in the library.
    pub missing: i64,
    /// Episodes (shows, in `GET /wanted/{id}` only).
    pub episodes: Vec<TargetStatus>,
    /// Movies' release dates (YYYY-MM-DD).
    pub cinema_date: Option<String>,
    pub digital_date: Option<String>,
    pub physical_date: Option<String>,
    /// Albums: their artist in the library, when there (their page).
    pub artist_item_id: Option<i64>,
    /// Albums: the library artist's picture, when the artist is there.
    pub artist_poster_url: Option<String>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ListQuery {
    /// `movie`, `show` or `album`.
    pub kind: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct AddWanted {
    pub library_id: i64,
    /// `movie`, `show` or `album`.
    pub kind: String,
    /// TMDB id (movies), TVmaze id (shows) or MusicBrainz release-group id (albums).
    pub provider_id: String,
    /// `all` (default), `future` or `some` (shows: only the episodes checked) or `none`.
    pub monitor: Option<String>,
    pub quality_profile_id: Option<i64>,
    /// Search the indexers right away (default true).
    pub search: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct EpisodeMonitor {
    pub season: i64,
    pub episode: i64,
    pub monitored: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateWanted {
    /// `all`, `future` (shows) or `none`; for shows, sets every episode accordingly. `some`
    /// (shows) keeps the episodes checked as they are, and leaves new ones out.
    pub monitor: Option<String>,
    /// Where later downloads are imported; files already imported stay.
    pub library_id: Option<i64>,
    /// Null goes back to the library's profile.
    #[serde(default, deserialize_with = "present")]
    #[schema(value_type = Option<i64>)]
    pub quality_profile_id: Option<Option<i64>>,
    /// Per-episode toggles, applied after `monitor`.
    pub episodes: Option<Vec<EpisodeMonitor>>,
}

fn present<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Option<i64>>, D::Error> {
    Option::<i64>::deserialize(d).map(Some)
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ReleasesQuery {
    /// Shows: the season, and the episode (leave it out for season packs).
    pub season: Option<i64>,
    pub episode: Option<i64>,
}

pub fn check_kind(kind: &str) -> Result<(), ApiError> {
    match kind {
        "movie" | "show" | "album" => Ok(()),
        _ => Err(ApiError::BadRequest(
            "kind must be movie, show or album".into(),
        )),
    }
}

/// Where titles of a kind come from.
pub fn provider(kind: &str) -> &'static str {
    match kind {
        "movie" => "tmdb",
        "album" | "artist" => "musicbrainz",
        _ => "tvmaze",
    }
}

fn check_monitor(kind: &str, monitor: &str) -> Result<(), ApiError> {
    match (kind, monitor) {
        (_, "all" | "none") | ("show", "future" | "some") => Ok(()),
        _ => Err(ApiError::BadRequest(
            "monitor must be all, none, or (shows) future or some".into(),
        )),
    }
}

async fn tmdb_key(state: &AppState) -> Result<(String, String), ApiError> {
    let settings = provider_settings(&state.db).await?;
    let key = settings.tmdb_key.ok_or_else(|| {
        ApiError::BadRequest(
            "movies need a TMDB key: add one in Settings → Posters and info".into(),
        )
    })?;
    Ok((key, settings.language))
}

pub(crate) fn provider_error(e: anyhow::Error) -> ApiError {
    ApiError::Rejected(
        StatusCode::BAD_GATEWAY,
        format!("the provider can't be reached: {e:#}"),
    )
}

async fn entry(
    state: &AppState,
    wanted: Wanted,
    with_episodes: bool,
    // The engine's downloads: where each wanted target's is.
    live: &[Download],
) -> Result<WantedEntry, ApiError> {
    let mut targets = monitor::targets(&state.db, &wanted).await?;
    monitor::attach_downloads(&mut targets, wanted.id, live);
    let library_name: Option<String> =
        sqlx::query_scalar("SELECT name FROM libraries WHERE id = ?")
            .bind(wanted.library_id)
            .fetch_optional(&state.db)
            .await?;
    let today: String = sqlx::query_scalar("SELECT date('now')")
        .fetch_one(&state.db)
        .await?;
    let (artist_item_id, artist_poster_url) = match &wanted.artist {
        Some(name) if wanted.kind == "album" => {
            let (id, poster) = crate::api::monitoring::library_artist("?1", "?2", "NULL");
            sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT {id}, {poster}")))
                .bind(wanted.library_id)
                .bind(name)
                .fetch_one(&state.db)
                .await?
        }
        _ => (None, None),
    };
    let (status, quality, missing, download) = if wanted.kind != "show" {
        let single = &targets[0];
        (
            single.status,
            single.quality.clone(),
            i64::from(single.status == Status::Missing),
            single.download.clone(),
        )
    } else {
        let aired: Vec<&TargetStatus> = targets
            .iter()
            .filter(|t| t.monitored && t.air_date.as_deref().is_some_and(|d| d <= today.as_str()))
            .collect();
        let count = |s: Status| aired.iter().filter(|t| t.status == s).count();
        let status = [Status::Missing, Status::Downloading, Status::Upgradable]
            .into_iter()
            .find(|s| count(*s) > 0)
            .unwrap_or(Status::Available);
        let download = aired
            .iter()
            .filter_map(|t| t.download.as_ref())
            .min_by_key(|d| d.import_error.is_none())
            .cloned();
        (status, None, count(Status::Missing) as i64, download)
    };
    Ok(WantedEntry {
        id: wanted.id,
        library_id: wanted.library_id,
        kind: wanted.kind.clone(),
        provider_id: wanted.provider_id,
        title: wanted.title,
        artist: wanted.artist,
        year: wanted.year,
        poster_url: wanted.poster_url,
        external_ids: wanted.external_ids.0,
        quality_profile_id: wanted.quality_profile_id,
        profile_id: wanted.profile_id,
        monitor: wanted.monitor,
        added_at: wanted.added_at,
        status,
        quality,
        library_name,
        download,
        missing,
        episodes: if with_episodes && wanted.kind == "show" {
            targets
        } else {
            Vec::new()
        },
        cinema_date: wanted.cinema_date,
        digital_date: wanted.digital_date,
        physical_date: wanted.physical_date,
        artist_item_id,
        artist_poster_url,
    })
}

/// Sets every episode's flag from the show's monitor setting. Specials (season 0) are only monitored by hand.
async fn apply_monitor(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    id: i64,
    monitor: &str,
) -> Result<(), ApiError> {
    let rule = match monitor {
        // The episodes checked stay so.
        "some" => return Ok(()),
        "all" => "season > 0",
        "future" => "season > 0 AND (air_date IS NULL OR air_date > date('now'))",
        _ => "0",
    };
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE wanted_episodes SET monitored = ({rule}) WHERE wanted_id = ?"
    )))
    .bind(id)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

async fn found(state: &AppState, id: i64) -> Result<Wanted, ApiError> {
    monitor::find(&state.db, id)
        .await?
        .ok_or(ApiError::NotFound)
}

/// Searches TMDB (movies), TVmaze (shows) or MusicBrainz (albums, artists) for titles to add.
#[utoipa::path(operation_id = "discover_search", get, path = "/discover/search", tag = "monitoring", params(DiscoverQuery),
    responses((status = 200, body = Vec<Discovered>), (status = 400, body = crate::error::Problem), (status = 502, body = crate::error::Problem)))]
pub async fn discover(
    State(state): State<AppState>,
    _: Admin,
    ApiQuery(query): ApiQuery<DiscoverQuery>,
) -> Result<Json<Vec<Discovered>>, ApiError> {
    if query.kind == "artist" {
        return Ok(Json(search_artists(&state, &query.q).await?));
    }
    Ok(Json(search_titles(&state, &query.kind, &query.q).await?))
}

/// Artists matching `q` on MusicBrainz, each noting whether it is already monitored.
pub(crate) async fn search_artists(state: &AppState, q: &str) -> Result<Vec<Discovered>, ApiError> {
    let q = q.trim();
    if q.is_empty() {
        return Err(ApiError::BadRequest("q is required".into()));
    }
    let found = musicbrainz::artist_candidates(&state.metadata.http, q)
        .await
        .map_err(provider_error)?;
    let mut out = Vec::with_capacity(found.len());
    for m in found {
        let wanted_id = sqlx::query_scalar("SELECT id FROM monitored_artists WHERE mbid = ?")
            .bind(&m.provider_id)
            .fetch_optional(&state.db)
            .await?;
        out.push(Discovered {
            provider_id: m.provider_id,
            title: m.title,
            artist: None,
            year: m.year,
            overview: m.overview,
            poster_url: None,
            wanted_id,
        });
    }
    Ok(out)
}

/// Movies (TMDB), shows (TVmaze) or albums (MusicBrainz) matching `q`, each noting whether it is already wanted.
pub async fn search_titles(
    state: &AppState,
    kind: &str,
    q: &str,
) -> Result<Vec<Discovered>, ApiError> {
    check_kind(kind)?;
    let q = q.trim();
    if q.is_empty() {
        return Err(ApiError::BadRequest("q is required".into()));
    }
    let http = &state.metadata.http;
    let found = match kind {
        "movie" => {
            let (key, language) = tmdb_key(state).await?;
            tmdb::search_movies(http, &key, &language, q).await
        }
        "album" => musicbrainz::search_albums(http, q).await,
        _ => tvmaze::search_shows(http, q).await,
    }
    .map_err(provider_error)?;
    let provider = provider(kind);
    let mut out = Vec::with_capacity(found.len());
    for m in found {
        let wanted_id = sqlx::query_scalar(
            "SELECT id FROM wanted WHERE kind = ? AND provider = ? AND provider_id = ?",
        )
        .bind(kind)
        .bind(provider)
        .bind(&m.provider_id)
        .fetch_optional(&state.db)
        .await?;
        out.push(Discovered {
            provider_id: m.provider_id,
            title: m.title,
            artist: m.artist,
            year: m.year,
            overview: m.overview,
            poster_url: m.poster_url,
            wanted_id,
        });
    }
    Ok(out)
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct IdentifyQuery {
    /// A release or torrent name.
    pub name: String,
}

/// What a release name is, with the titles it may be.
#[derive(Debug, Serialize, ToSchema)]
pub struct Identified {
    /// `movie`, `show` or `album`.
    pub kind: String,
    /// The title as read from the name.
    pub title: String,
    pub year: Option<i64>,
    pub season: Option<i64>,
    pub episodes: Vec<i64>,
    /// Best match first.
    pub matches: Vec<Discovered>,
}

/// Best first: the same title, then the same year, then the provider's order.
fn rank(matches: &mut [Discovered], title: &str, year: Option<i64>) {
    let wanted = crate::library::parse::normalize(title);
    matches.sort_by_key(|m| {
        (
            crate::library::parse::normalize(&m.title) != wanted,
            year.is_none() || m.year != year,
        )
    });
}

/// Guesses the movie, show or album a release is from its name.
#[utoipa::path(operation_id = "identify_release", get, path = "/releases/identify", tag = "acquisition", params(IdentifyQuery),
    responses((status = 200, body = Identified), (status = 400, body = crate::error::Problem), (status = 502, body = crate::error::Problem)))]
pub async fn identify(
    State(state): State<AppState>,
    _: Admin,
    ApiQuery(query): ApiQuery<IdentifyQuery>,
) -> Result<Json<Identified>, ApiError> {
    let info = crate::acquire::release::parse(query.name.trim());
    if info.title.trim().is_empty() {
        return Err(ApiError::BadRequest("no title in this name".into()));
    }
    let kind = if info.season.is_some() || !info.episodes.is_empty() {
        "show"
    } else if info.is_music() {
        "album"
    } else {
        "movie"
    };
    let mut matches = search_titles(&state, kind, &info.title).await?;
    rank(&mut matches, &info.title, info.year);
    Ok(Json(Identified {
        kind: kind.into(),
        title: info.title,
        year: info.year,
        season: info.season,
        episodes: info.episodes,
        matches,
    }))
}

/// The wanted list with each entry's status.
#[utoipa::path(operation_id = "list_wanted", get, path = "/wanted", tag = "monitoring", params(ListQuery),
    responses((status = 200, body = Vec<WantedEntry>), (status = 403, body = crate::error::Problem)))]
pub async fn list(
    State(state): State<AppState>,
    _: Admin,
    ApiQuery(query): ApiQuery<ListQuery>,
) -> Result<Json<Vec<WantedEntry>>, ApiError> {
    let rows: Vec<Wanted> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {WANTED_COLUMNS} FROM {WANTED_FROM} WHERE ?1 IS NULL OR w.kind = ?1 ORDER BY w.title COLLATE NOCASE"
    )))
    .bind(&query.kind)
    .fetch_all(&state.db)
    .await?;
    let mut out = Vec::with_capacity(rows.len());
    let live = state.torrents.list().await?;
    for row in rows {
        let entry = entry(&state, row, false, &live).await?;
        // Not monitored and already here: nothing is wanted, not even an upgrade. A missing one stays, "not wanted for now".
        if entry.monitor == "none" && matches!(entry.status, Status::Available | Status::Upgradable)
        {
            continue;
        }
        out.push(entry);
    }
    Ok(Json(out))
}

/// Adds a movie or show to a library's wanted list, and searches for it unless `search` is false.
#[utoipa::path(operation_id = "add_wanted", post, path = "/wanted", tag = "monitoring", request_body = AddWanted,
    responses(
        (status = 201, body = WantedEntry),
        (status = 400, description = "Wrong library kind, unknown title, or no TMDB key for movies", body = crate::error::Problem),
        (status = 409, description = "Already wanted", body = crate::error::Problem),
    ))]
pub async fn add(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<AddWanted>,
) -> Result<(StatusCode, Json<WantedEntry>), ApiError> {
    let monitor = body.monitor.clone().unwrap_or_else(|| "all".into());
    let id = create_entry(
        &state,
        &body.kind,
        &body.provider_id,
        body.library_id,
        &monitor,
        body.quality_profile_id,
    )
    .await?;
    if body.search.unwrap_or(true) && monitor != "none" {
        state.monitor.request(&state, Job::Entry(id));
    }
    let wanted = found(&state, id).await?;
    Ok((
        StatusCode::CREATED,
        Json(entry(&state, wanted, true, &state.torrents.list().await?).await?),
    ))
}

/// Checks that `library_id` exists and holds this kind of title.
pub async fn check_library(state: &AppState, library_id: i64, kind: &str) -> Result<(), ApiError> {
    let library_kind: String = sqlx::query_scalar("SELECT kind FROM libraries WHERE id = ?")
        .bind(library_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| ApiError::BadRequest("no such library".into()))?;
    let expected = match kind {
        "movie" => "movies",
        "album" => "music",
        _ => "shows",
    };
    if library_kind != expected {
        return Err(ApiError::BadRequest(format!(
            "a {kind} goes in a {expected} library"
        )));
    }
    Ok(())
}

/// The wanted entry for a title, or a new one that isn't monitored (for a download added by hand).
pub async fn ensure_entry(
    state: &AppState,
    kind: &str,
    provider_id: &str,
    library_id: i64,
) -> Result<i64, ApiError> {
    check_kind(kind)?;
    check_library(state, library_id, kind).await?;
    let provider = provider(kind);
    let existing = sqlx::query_scalar(
        "SELECT id FROM wanted WHERE kind = ? AND provider = ? AND provider_id = ?",
    )
    .bind(kind)
    .bind(provider)
    .bind(provider_id.trim())
    .fetch_optional(&state.db)
    .await?;
    match existing {
        Some(id) => Ok(id),
        None => create_entry(state, kind, provider_id.trim(), library_id, "none", None).await,
    }
}

/// A title at its provider, with a show's episodes.
pub async fn lookup(
    state: &AppState,
    kind: &str,
    provider_id: &str,
) -> Result<(crate::metadata::Matched, Option<tvmaze::ShowMatch>), ApiError> {
    check_kind(kind)?;
    let unknown = || ApiError::BadRequest(format!("the provider has no {kind} with this id"));
    let http = &state.metadata.http;
    let (matched, show) = if kind == "movie" {
        let (key, language) = tmdb_key(state).await?;
        let movie = tmdb::movie(http, &key, &language, provider_id)
            .await
            .map_err(provider_error)?
            .ok_or_else(unknown)?;
        (movie, None)
    } else if kind == "album" {
        let album = musicbrainz::album(http, provider_id)
            .await
            .map_err(provider_error)?
            .ok_or_else(unknown)?;
        (album, None)
    } else {
        let show = tvmaze::show(http, provider_id)
            .await
            .map_err(provider_error)?
            .ok_or_else(unknown)?;
        (show.show.clone(), Some(show))
    };
    Ok((matched, show))
}

/// What monitoring a title did.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Monitoring {
    /// New on the wanted list.
    Added,
    /// Its entry was there, not monitored: it is now.
    Monitored,
    AlreadyMonitored,
}

/// Monitors a title: its missing parts, new episodes and better quality get searched. Its wanted
/// entry is monitored again, or made in `library_id`. Not searched here.
pub async fn monitor_title(
    state: &AppState,
    kind: &str,
    provider_id: &str,
    library_id: i64,
    quality_profile_id: Option<i64>,
) -> Result<(i64, Monitoring), ApiError> {
    check_kind(kind)?;
    let existing: Option<(i64, String)> = sqlx::query_as(
        "SELECT id, monitor FROM wanted WHERE kind = ? AND provider = ? AND provider_id = ?",
    )
    .bind(kind)
    .bind(provider(kind))
    .bind(provider_id.trim())
    .fetch_optional(&state.db)
    .await?;
    match existing {
        Some((id, monitor)) if monitor != "none" => Ok((id, Monitoring::AlreadyMonitored)),
        Some((id, _)) => {
            let mut tx = crate::db::begin_write(&state.db).await?;
            sqlx::query("UPDATE wanted SET monitor = 'all' WHERE id = ?")
                .bind(id)
                .execute(&mut *tx)
                .await?;
            apply_monitor(&mut tx, id, "all").await?;
            tx.commit().await?;
            state
                .events
                .publish("wanted.changed", serde_json::json!({ "id": id }));
            Ok((id, Monitoring::Monitored))
        }
        None => Ok((
            create_entry(
                state,
                kind,
                provider_id.trim(),
                library_id,
                "all",
                quality_profile_id,
            )
            .await?,
            Monitoring::Added,
        )),
    }
}

/// A show's TVmaze id from its TVDB or IMDb id; None when TVmaze doesn't know it.
pub async fn show_tvmaze(
    state: &AppState,
    tvdb: Option<&str>,
    imdb: Option<&str>,
) -> Option<String> {
    let http = &state.metadata.http;
    for (source, id) in [("thetvdb", tvdb), ("imdb", imdb)] {
        if let Some(id) = id
            && let Ok(Some(found)) = tvmaze::lookup(http, source, id).await
        {
            return Some(found);
        }
    }
    None
}

/// Adds a title to the wanted list from its provider id; it isn't searched here.
pub async fn create_entry(
    state: &AppState,
    kind: &str,
    provider_id: &str,
    library_id: i64,
    monitor: &str,
    quality_profile_id: Option<i64>,
) -> Result<i64, ApiError> {
    check_kind(kind)?;
    check_monitor(kind, monitor)?;
    check_library(state, library_id, kind).await?;
    if let Some(id) = quality_profile_id {
        crate::api::quality_profiles::find(state, id)
            .await
            .map_err(|_| ApiError::BadRequest("no such quality profile".into()))?;
    }
    let (matched, show) = lookup(state, kind, provider_id).await?;
    let mut tx = crate::db::begin_write(&state.db).await?;
    let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO wanted (library_id, kind, provider, provider_id, title, year, external_ids, poster_url,
                             quality_profile_id, monitor, added_at, refreshed_at, artist, release_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, {NOW}, {NOW}, ?, ?) RETURNING id"
    )))
    .bind(library_id)
    .bind(kind)
    .bind(provider(kind))
    .bind(&matched.provider_id)
    .bind(&matched.title)
    .bind(matched.year)
    .bind(sqlx::types::Json(&matched.external_ids))
    .bind(&matched.poster_url)
    .bind(quality_profile_id)
    .bind(monitor)
    .bind(&matched.artist)
    // An album's first release date (MusicBrainz), for the calendar.
    .bind(matched.air_date.as_ref().filter(|_| kind == "album"))
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| {
        if is_unique_violation(&e) {
            ApiError::Conflict("it is already on the wanted list".into())
        } else {
            e.into()
        }
    })?;
    if let Some(show) = &show {
        monitor::save_episodes(&mut tx, id, show, false).await?;
        apply_monitor(&mut tx, id, monitor).await?;
    }
    tx.commit().await?;
    if kind == "movie"
        && let Err(e) = monitor::refresh_movie(state, id).await
    {
        tracing::warn!(error = format!("{e:#}"), "release dates not fetched");
    }
    state
        .events
        .publish("wanted.changed", serde_json::json!({ "id": id }));
    Ok(id)
}

/// One wanted entry with its episodes.
#[utoipa::path(operation_id = "get_wanted", get, path = "/wanted/{id}", tag = "monitoring",
    params(("id" = i64, Path, description = "Wanted id")),
    responses((status = 200, body = WantedEntry), (status = 404, body = crate::error::Problem)))]
pub async fn get(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<WantedEntry>, ApiError> {
    let wanted = found(&state, id).await?;
    Ok(Json(
        entry(&state, wanted, true, &state.torrents.list().await?).await?,
    ))
}

/// Changes what is monitored, or the quality profile.
#[utoipa::path(operation_id = "update_wanted", patch, path = "/wanted/{id}", tag = "monitoring", request_body = UpdateWanted,
    params(("id" = i64, Path, description = "Wanted id")),
    responses((status = 200, body = WantedEntry), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn update(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<UpdateWanted>,
) -> Result<Json<WantedEntry>, ApiError> {
    let wanted = found(&state, id).await?;
    if let Some(monitor) = &body.monitor {
        check_monitor(&wanted.kind, monitor)?;
    }
    if let Some(Some(profile)) = body.quality_profile_id {
        crate::api::quality_profiles::find(&state, profile)
            .await
            .map_err(|_| ApiError::BadRequest("no such quality profile".into()))?;
    }
    if let Some(library) = body.library_id {
        check_library(&state, library, &wanted.kind).await?;
    }
    let mut tx = crate::db::begin_write(&state.db).await?;
    if let Some(library) = body.library_id {
        sqlx::query("UPDATE wanted SET library_id = ? WHERE id = ?")
            .bind(library)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(monitor) = &body.monitor {
        sqlx::query("UPDATE wanted SET monitor = ? WHERE id = ?")
            .bind(monitor)
            .bind(id)
            .execute(&mut *tx)
            .await?;
        apply_monitor(&mut tx, id, monitor).await?;
    }
    if let Some(profile) = body.quality_profile_id {
        sqlx::query("UPDATE wanted SET quality_profile_id = ? WHERE id = ?")
            .bind(profile)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    for e in body.episodes.iter().flatten() {
        sqlx::query(
            "UPDATE wanted_episodes SET monitored = ? WHERE wanted_id = ? AND season = ? AND episode = ?",
        )
        .bind(e.monitored)
        .bind(id)
        .bind(e.season)
        .bind(e.episode)
        .execute(&mut *tx)
        .await?;
    }
    // "None", then an episode checked: that one is wanted, so the show is looked for again.
    if body.episodes.iter().flatten().any(|e| e.monitored) {
        sqlx::query("UPDATE wanted SET monitor = 'some' WHERE id = ? AND monitor = 'none'")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    state
        .events
        .publish("wanted.changed", serde_json::json!({ "id": id }));
    let wanted = found(&state, id).await?;
    Ok(Json(
        entry(&state, wanted, true, &state.torrents.list().await?).await?,
    ))
}

/// Removes an entry from the wanted list. Files and downloads stay.
#[utoipa::path(operation_id = "remove_wanted", delete, path = "/wanted/{id}", tag = "monitoring",
    params(("id" = i64, Path, description = "Wanted id")),
    responses((status = 204, description = "Removed"), (status = 404, body = crate::error::Problem)))]
pub async fn remove(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    let removed = sqlx::query("DELETE FROM wanted WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?
        .rows_affected();
    if removed == 0 {
        return Err(ApiError::NotFound);
    }
    state
        .events
        .publish("wanted.changed", serde_json::json!({ "id": id }));
    Ok(StatusCode::NO_CONTENT)
}

/// Searches the indexers for what this entry is missing, in the background.
/// What a search found.
#[derive(Debug, Serialize, ToSchema)]
pub struct SearchOutcome {
    /// The releases grabbed (now in Downloads); none when nothing fits yet.
    pub grabbed: Vec<String>,
}

/// Searches the indexers now for what the entry is missing and grabs what fits; answers once done.
#[utoipa::path(operation_id = "search_wanted", post, path = "/wanted/{id}/search", tag = "monitoring",
    params(("id" = i64, Path, description = "Wanted id")),
    responses((status = 200, body = SearchOutcome), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn search_one(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<SearchOutcome>, ApiError> {
    found(&state, id).await?;
    let wanted = monitor::find(&state.db, id)
        .await?
        .ok_or(ApiError::NotFound)?;
    let grabbed = monitor::search_entry(&state, &wanted, crate::acquire::budget::Origin::Direct)
        .await
        .map_err(|e| ApiError::BadRequest(format!("{e:#}")))?;
    Ok(Json(SearchOutcome { grabbed }))
}

/// Searches for everything missing on the wanted list, in the background.
#[utoipa::path(operation_id = "search_all_wanted", post, path = "/wanted/search", tag = "monitoring",
    responses((status = 202, description = "Search queued")))]
pub async fn search_every(State(state): State<AppState>, _: Admin) -> Result<StatusCode, ApiError> {
    state.monitor.request(&state, Job::AllMissing);
    Ok(StatusCode::ACCEPTED)
}

/// Releases for a movie or an episode, judged with its profile and the quality already in the library.
#[utoipa::path(operation_id = "wanted_releases", get, path = "/wanted/{id}/releases", tag = "monitoring",
    params(("id" = i64, Path, description = "Wanted id"), ReleasesQuery),
    responses((status = 200, body = Vec<FoundRelease>), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn releases(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
    ApiQuery(query): ApiQuery<ReleasesQuery>,
) -> Result<Json<Vec<FoundRelease>>, ApiError> {
    let wanted = found(&state, id).await?;
    let ids = &wanted.external_ids.0;
    let search = if wanted.kind != "show" {
        monitor::search_query(&wanted)
    } else {
        let season = query
            .season
            .ok_or_else(|| ApiError::BadRequest("give the season".into()))?;
        SearchQuery {
            q: Some(wanted.title.clone()),
            kind: Some("show".into()),
            tvdb: ids.get("thetvdb").cloned(),
            season: Some(season),
            episode: query.episode,
            ..Default::default()
        }
    };
    let targets = monitor::targets(&state.db, &wanted).await?;
    let existing = targets
        .iter()
        .find(|t| {
            t.season == query.season.filter(|_| wanted.kind == "show")
                && t.episode == query.episode.filter(|_| wanted.kind == "show")
        })
        .and_then(|t| t.quality.clone())
        .filter(|q| q != "unknown");
    let rules = match wanted.profile_id {
        Some(profile) => Some(
            crate::api::quality_profiles::find(&state, profile)
                .await?
                .rules(),
        ),
        None => None,
    };
    let pack_episodes = targets.iter().filter(|t| t.season == query.season).count() as i64;
    let episodes = monitor::known_episodes(&state.db, wanted.id).await?;
    let target = query
        .season
        .filter(|_| wanted.kind == "show")
        .map(|s| (s, query.episode.into_iter().collect()));
    let wait = match &rules {
        Some(r) => {
            monitor::wait_left(
                &state.db,
                wanted.id,
                &monitor::wait_key(&target),
                r.delay_hours,
                false,
            )
            .await?
        }
        None => None,
    };
    let mut found: Vec<FoundRelease> = search_all(
        &state,
        &search,
        crate::acquire::budget::Origin::Direct,
        wanted.only(),
        false,
    )
    .await?
    .into_iter()
    .map(|release| {
        let confidence =
            crate::acquire::confidence::confidence(&release.info, release.size, &wanted, &episodes);
        FoundRelease {
            decision: rules.as_ref().map(|r| {
                let existing = existing.as_deref().map(|quality| Existing {
                    quality,
                    proper: false,
                });
                let mut decision = decide::evaluate(
                    &release,
                    r,
                    &wanted.kind,
                    pack_episodes,
                    Some(confidence.score),
                    existing,
                );
                // Automatic grabs below the cutoff wait; a person can still grab it.
                if let Some(minutes) = wait.filter(|_| {
                    decision.accepted && quality::rank(&decision.quality) < quality::rank(&r.cutoff)
                }) {
                    decision.accepted = false;
                    let left = match minutes {
                        m if m >= 60 => format!("{} h {} min", m / 60, m % 60),
                        m => format!("{m} min"),
                    };
                    decision
                        .rejections
                        .push(format!("Waiting for a better release: {left} left"));
                }
                decision
            }),
            release,
            in_downloads: false,
            confidence: Some(confidence.score),
            confidence_reasons: confidence.reasons.iter().map(|r| (*r).to_owned()).collect(),
        }
    })
    .collect();
    crate::api::indexers::mark_downloading(&state, &mut found).await?;
    found.sort_by_key(|f| {
        f.decision
            .as_ref()
            .map(|d| (std::cmp::Reverse(d.accepted), std::cmp::Reverse(d.score)))
    });
    Ok(Json(found))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(title: &str, year: Option<i64>) -> Discovered {
        Discovered {
            provider_id: title.into(),
            title: title.into(),
            year,
            overview: None,
            poster_url: None,
            wanted_id: None,
            artist: None,
        }
    }

    #[test]
    fn identify_ranks_the_same_title_and_year_first() {
        let mut matches = vec![
            found("Dune: Part Two", Some(2024)),
            found("Dune", Some(1984)),
            found("Dune", Some(2021)),
        ];
        rank(&mut matches, "Dune", Some(2021));
        let order: Vec<_> = matches.iter().map(|m| (m.title.as_str(), m.year)).collect();
        assert_eq!(
            order,
            [
                ("Dune", Some(2021)),
                ("Dune", Some(1984)),
                ("Dune: Part Two", Some(2024))
            ]
        );
    }
}
