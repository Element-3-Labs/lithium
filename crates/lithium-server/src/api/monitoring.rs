//! "Monitored" on a movie, show, album or artist of the library (owners and admins): a title's
//! wanted entry, monitored or not; an artist followed for new albums.

use std::collections::BTreeMap;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::types::Json as DbJson;
use utoipa::ToSchema;

use crate::AppState;
use crate::acquire::monitor::Job;
use crate::api::session::is_unique_violation;
use crate::api::wanted::{self, monitor_title};
use crate::auth::Admin;
use crate::auth::NOW;
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::metadata::musicbrainz;

/// Whether an item is monitored.
#[derive(Debug, Serialize, ToSchema)]
pub struct ItemMonitoring {
    pub monitored: bool,
    /// Its wanted entry (movies, shows, albums), monitored or not.
    pub wanted_id: Option<i64>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct SetMonitoring {
    pub monitored: bool,
}

struct Item {
    kind: String,
    library_id: i64,
    title: String,
    ids: BTreeMap<String, String>,
}

/// Kind, library, title and external ids.
type ItemRow = (String, i64, String, DbJson<BTreeMap<String, String>>);

async fn item(state: &AppState, id: i64) -> Result<Item, ApiError> {
    let row: Option<ItemRow> =
        sqlx::query_as("SELECT kind, library_id, title, external_ids FROM items WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await?;
    let (kind, library_id, title, DbJson(ids)) = row.ok_or(ApiError::NotFound)?;
    if !matches!(kind.as_str(), "movie" | "show" | "album" | "artist") {
        return Err(ApiError::BadRequest(
            "only movies, shows, albums and artists are monitored".into(),
        ));
    }
    Ok(Item {
        kind,
        library_id,
        title,
        ids,
    })
}

/// The provider id a wanted entry of this item has (TMDB, TVmaze, MusicBrainz); for a show
/// without a TVmaze id, `resolve` asks TVmaze by its TVDB or IMDb id.
async fn provider_id(state: &AppState, item: &Item, resolve: bool) -> Option<String> {
    let key = match item.kind.as_str() {
        "movie" => "tmdb",
        "album" => "musicbrainz",
        _ => "tvmaze",
    };
    if let Some(id) = item.ids.get(key) {
        return Some(id.clone());
    }
    if item.kind == "show" && resolve {
        return wanted::show_tvmaze(
            state,
            item.ids.get("thetvdb").map(String::as_str),
            item.ids.get("imdb").map(String::as_str),
        )
        .await;
    }
    None
}

async fn current(state: &AppState, item: &Item) -> Result<ItemMonitoring, ApiError> {
    if item.kind == "artist" {
        let followed: Option<i64> = match item.ids.get("musicbrainz") {
            Some(mbid) => {
                sqlx::query_scalar("SELECT id FROM monitored_artists WHERE mbid = ?")
                    .bind(mbid)
                    .fetch_optional(&state.db)
                    .await?
            }
            None => None,
        };
        return Ok(ItemMonitoring {
            monitored: followed.is_some(),
            wanted_id: None,
        });
    }
    let Some(provider_id) = provider_id(state, item, false).await else {
        return Ok(ItemMonitoring {
            monitored: false,
            wanted_id: None,
        });
    };
    let entry: Option<(i64, String)> = sqlx::query_as(
        "SELECT id, monitor FROM wanted WHERE kind = ? AND provider = ? AND provider_id = ?",
    )
    .bind(&item.kind)
    .bind(wanted::provider(&item.kind))
    .bind(&provider_id)
    .fetch_optional(&state.db)
    .await?;
    Ok(ItemMonitoring {
        monitored: entry.as_ref().is_some_and(|(_, m)| m != "none"),
        wanted_id: entry.map(|(id, _)| id),
    })
}

/// Whether a movie, show, album or artist is monitored.
#[utoipa::path(operation_id = "get_item_monitoring", get, path = "/items/{id}/monitoring", tag = "monitoring",
    params(("id" = i64, Path, description = "Item id")),
    responses((status = 200, body = ItemMonitoring), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn get(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<ItemMonitoring>, ApiError> {
    let item = item(&state, id).await?;
    Ok(Json(current(&state, &item).await?))
}

/// Monitors a movie, show or album (its missing parts, new episodes and better quality are
/// searched), or follows an artist (their new albums are added to the wanted list); or stops.
#[utoipa::path(operation_id = "set_item_monitoring", put, path = "/items/{id}/monitoring", tag = "monitoring",
    request_body = SetMonitoring,
    params(("id" = i64, Path, description = "Item id")),
    responses((status = 200, body = ItemMonitoring), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn set(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<SetMonitoring>,
) -> Result<Json<ItemMonitoring>, ApiError> {
    let item = item(&state, id).await?;
    if item.kind == "artist" {
        let mbid = item.ids.get("musicbrainz").ok_or_else(|| {
            ApiError::BadRequest("this artist isn't matched to MusicBrainz".into())
        })?;
        if body.monitored {
            follow_artist(&state, mbid, &item.title, item.library_id, "future", None).await?;
        } else {
            sqlx::query("DELETE FROM monitored_artists WHERE mbid = ?")
                .bind(mbid)
                .execute(&state.db)
                .await?;
        }
    } else if body.monitored {
        let provider_id = provider_id(&state, &item, true).await.ok_or_else(|| {
            ApiError::BadRequest("this title isn't matched to its provider".into())
        })?;
        let (entry, _) =
            monitor_title(&state, &item.kind, &provider_id, item.library_id, None).await?;
        state.monitor.request(&state, Job::Entry(entry));
    } else if let Some(entry) = current(&state, &item).await?.wanted_id {
        sqlx::query("UPDATE wanted SET monitor = 'none' WHERE id = ?")
            .bind(entry)
            .execute(&state.db)
            .await?;
        state
            .events
            .publish("wanted.changed", serde_json::json!({ "id": entry }));
    }
    Ok(Json(current(&state, &item).await?))
}

/// Follows an artist for new albums (`monitor`: all of theirs, or those released from now on);
/// already followed, it stays as it was. Checked on the monitor's next round.
pub async fn follow_artist(
    state: &AppState,
    mbid: &str,
    name: &str,
    library_id: i64,
    monitor: &str,
    quality_profile_id: Option<i64>,
) -> Result<bool, ApiError> {
    wanted::check_library(state, library_id, "album").await?;
    let added = sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO monitored_artists (library_id, mbid, name, quality_profile_id, monitor, added_at) VALUES (?, ?, ?, ?, ?, {NOW})"
    )))
    .bind(library_id)
    .bind(mbid)
    .bind(name)
    .bind(quality_profile_id)
    .bind(monitor)
    .execute(&state.db)
    .await;
    match added {
        Ok(_) => {
            state.monitor.request(state, Job::Artists);
            Ok(true)
        }
        Err(e) if is_unique_violation(&e) => Ok(false),
        Err(e) => Err(e.into()),
    }
}

/// An artist followed for new albums.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct MonitoredArtist {
    pub id: i64,
    pub name: String,
    pub mbid: String,
    pub library_id: i64,
    /// `all` (every album of theirs) or `future` (released since they were added).
    pub monitor: String,
    pub added_at: String,
    pub checked_at: Option<String>,
    /// The artist in the library, when there: their page.
    pub item_id: Option<i64>,
    /// Their picture: the library artist's, else none.
    pub poster_url: Option<String>,
}

/// The library artist of `library` (an SQL expression) named `name` or with MusicBrainz id
/// `mbid`, the id first: `(id, poster URL)` SQL expressions.
pub(crate) fn library_artist(library: &str, name: &str, mbid: &str) -> (String, String) {
    let pick = |value: &str| {
        format!(
            "(SELECT {value} FROM items la WHERE la.library_id = {library} AND la.parent_id IS NULL AND la.kind = 'artist'
               AND (la.provider_id = {mbid} OR lower(la.title) = lower({name}))
             ORDER BY la.provider_id IS {mbid} DESC, la.id LIMIT 1)"
        )
    };
    (pick("la.id"), pick(&crate::api::items::poster_url("la")))
}

fn monitored_columns() -> String {
    let (id, poster) = library_artist("m.library_id", "m.name", "m.mbid");
    format!(
        "m.id, m.name, m.mbid, m.library_id, m.monitor, m.added_at, m.checked_at, {id} AS item_id, {poster} AS poster_url FROM monitored_artists m"
    )
}

/// The artists followed for new albums.
#[utoipa::path(operation_id = "list_monitored_artists", get, path = "/monitored-artists", tag = "monitoring",
    responses((status = 200, body = Vec<MonitoredArtist>)))]
pub async fn artists(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<Vec<MonitoredArtist>>, ApiError> {
    Ok(Json(
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {} ORDER BY m.name COLLATE NOCASE",
            monitored_columns()
        )))
        .fetch_all(&state.db)
        .await?,
    ))
}

/// An artist to follow, found on MusicBrainz.
#[derive(Debug, Deserialize, ToSchema)]
pub struct AddArtist {
    /// MusicBrainz artist id.
    pub mbid: String,
    /// The music library their albums go to.
    pub library_id: i64,
    /// `all` (every album of theirs) or `future` (released from now on).
    pub monitor: String,
    /// Their albums' quality profile; none: the library's.
    pub quality_profile_id: Option<i64>,
}

/// Follows an artist who may not be in a library yet: their albums missing from it join the
/// wanted list (all of them, or those released from now on) and are searched.
#[utoipa::path(operation_id = "add_monitored_artist", post, path = "/monitored-artists", tag = "monitoring",
    request_body = AddArtist,
    responses((status = 201, body = MonitoredArtist), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem), (status = 409, body = crate::error::Problem), (status = 502, body = crate::error::Problem)))]
pub async fn add_artist(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<AddArtist>,
) -> Result<(StatusCode, Json<MonitoredArtist>), ApiError> {
    if !matches!(body.monitor.as_str(), "all" | "future") {
        return Err(ApiError::BadRequest("monitor must be all or future".into()));
    }
    if let Some(id) = body.quality_profile_id {
        crate::api::quality_profiles::find(&state, id)
            .await
            .map_err(|_| ApiError::BadRequest("no such quality profile".into()))?;
    }
    // The name comes from MusicBrainz, which also proves the id.
    let artist = musicbrainz::artist(&state.metadata.http, &body.mbid)
        .await
        .map_err(|e| {
            ApiError::Rejected(
                StatusCode::BAD_GATEWAY,
                format!("the provider can't be reached: {e:#}"),
            )
        })?
        .ok_or(ApiError::NotFound)?;
    if !follow_artist(
        &state,
        &body.mbid,
        &artist.title,
        body.library_id,
        &body.monitor,
        body.quality_profile_id,
    )
    .await?
    {
        return Err(ApiError::Conflict(format!(
            "{} is already monitored",
            artist.title
        )));
    }
    let added = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {} WHERE m.mbid = ?",
        monitored_columns()
    )))
    .bind(&body.mbid)
    .fetch_one(&state.db)
    .await?;
    Ok((StatusCode::CREATED, Json(added)))
}

/// Stops following an artist; their albums already wanted stay.
#[utoipa::path(operation_id = "remove_monitored_artist", delete, path = "/monitored-artists/{id}", tag = "monitoring",
    params(("id" = i64, Path, description = "Monitored artist id")),
    responses((status = 204, description = "Not followed any more"), (status = 404, body = crate::error::Problem)))]
pub async fn remove_artist(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    let gone = sqlx::query("DELETE FROM monitored_artists WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    if gone.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}
