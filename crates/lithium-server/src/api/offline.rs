//! Keeping titles on a device: what a title or playlist kept offline holds (its manifest), with
//! links the device downloads and resumes, and the metadata it shows without the server.

use std::collections::HashMap;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::api::items::{Playable, PlayableQuery, item_select_with, visible_item};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};
use crate::library::item_visible;

/// The quality a device keeps videos in.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, Serialize, ToSchema)]
pub enum Quality {
    /// The library's file as it is.
    #[default]
    #[serde(rename = "original")]
    Original,
    #[serde(rename = "1080p")]
    P1080,
    #[serde(rename = "720p")]
    P720,
}

/// What a device asks to keep.
#[derive(Debug, Default, Deserialize, ToSchema)]
pub struct OfflineRequest {
    #[serde(default)]
    pub quality: Quality,
    /// Shows and seasons: only the next this many unwatched episodes (all when absent or 0).
    pub keep: Option<i64>,
}

/// One title to keep: a movie, episode, track or video.
#[derive(Debug, Serialize, ToSchema)]
pub struct OfflineLeaf {
    /// Its metadata (with its album and artist), shown without the server.
    #[serde(flatten)]
    pub item: Playable,
    pub file_id: i64,
    /// Bytes to download.
    pub size: i64,
    /// Changes when the file or the quality does: the device downloads it again.
    pub version: String,
    /// Downloads the file, resuming by byte ranges, for 24 hours without other sign-in.
    pub url: String,
}

/// What a title or playlist kept offline holds, in its order.
#[derive(Debug, Serialize, ToSchema)]
pub struct OfflineManifest {
    pub leaves: Vec<OfflineLeaf>,
}

const ALBUM_COLUMNS: &str =
    ", al.title AS album, al.id AS album_id, ar.title AS artist, ar.id AS artist_id";

/// The titles to keep for item `id` (itself, or the movies, episodes, tracks and videos under
/// it), as `Playable` rows in their order.
async fn leaves_of(
    state: &AppState,
    current: &CurrentUser,
    id: i64,
) -> Result<Vec<Playable>, ApiError> {
    Ok(sqlx::query_as(&item_select_with(
        ALBUM_COLUMNS,
        &format!(
            "LEFT JOIN items pp ON pp.id = i.parent_id
             LEFT JOIN items al ON al.id = i.parent_id AND al.kind = 'album'
             LEFT JOIN items ar ON ar.id = al.parent_id AND ar.kind = 'artist'
             WHERE i.id IN (WITH RECURSIVE tree(id) AS (
                     SELECT ?2 UNION ALL SELECT c.id FROM items c JOIN tree t ON c.parent_id = t.id)
                   SELECT id FROM tree)
               AND i.kind IN ('movie', 'episode', 'track', 'video') AND {}
             ORDER BY coalesce(pp.index_number, 0), pp.sort_title, coalesce(i.index_number, 0), i.sort_title",
            item_visible("i", current)
        ),
    ))
    .bind(current.user.id)
    .bind(id)
    .fetch_all(&state.db)
    .await?)
}

/// The manifest of `rows`: those the person may download, with their first file and a link.
async fn manifest(
    state: &AppState,
    rows: Vec<Playable>,
    quality: Quality,
) -> Result<OfflineManifest, ApiError> {
    let rows: Vec<Playable> = rows.into_iter().filter(|r| r.item.can_download).collect();
    let mut files: HashMap<i64, (i64, String, i64, i64)> = HashMap::new();
    for row in &rows {
        // The title page's choice: the first file by path.
        let file: Option<(i64, String, i64, i64)> = sqlx::query_as(
            "SELECT id, path, size, modified_at FROM media_files WHERE item_id = ? ORDER BY path LIMIT 1",
        )
        .bind(row.item.id)
        .fetch_optional(&state.db)
        .await?;
        if let Some(file) = file {
            files.insert(row.item.id, file);
        }
    }
    let quality_name = serde_json::to_value(quality)
        .ok()
        .and_then(|v| v.as_str().map(str::to_owned))
        .unwrap_or_default();
    let leaves = rows
        .into_iter()
        .filter_map(|row| {
            let (file_id, path, size, modified) = files.remove(&row.item.id)?;
            let name = path.rsplit(['/', '\\']).next().unwrap_or(&path).to_owned();
            let token = state.media_downloads.offline(name, path);
            Some(OfflineLeaf {
                item: row,
                file_id,
                size,
                version: format!("{file_id}-{modified}-{size}-{quality_name}"),
                url: format!("/api/v1/download/{token}"),
            })
        })
        .collect();
    Ok(OfflineManifest { leaves })
}

fn downloads_allowed(current: &CurrentUser) -> Result<(), ApiError> {
    if current.user.can_download {
        Ok(())
    } else {
        Err(ApiError::Rejected(
            StatusCode::FORBIDDEN,
            "Downloads are off for you on this server.".into(),
        ))
    }
}

/// What a title kept offline holds: itself, or a show's episodes (the next `keep` unwatched),
/// a season's, an artist's or an album's tracks, that the caller may download.
#[utoipa::path(post, path = "/offline/items/{id}", operation_id = "offline_item", tag = "offline",
    params(("id" = i64, Path, description = "Item id")),
    request_body = OfflineRequest,
    responses((status = 200, body = OfflineManifest), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn item(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(request): ApiJson<OfflineRequest>,
) -> Result<Json<OfflineManifest>, ApiError> {
    downloads_allowed(&current)?;
    visible_item(&state, &current, id).await?;
    let mut rows = leaves_of(&state, &current, id).await?;
    if let Some(keep) = request.keep.filter(|&n| n > 0) {
        // Only the next unwatched episodes; other kinds are kept whole.
        let mut kept = 0;
        rows.retain(|r| {
            if r.item.kind != crate::library::ItemKind::Episode {
                return true;
            }
            let next = !r.item.watched && kept < keep;
            kept += i64::from(next);
            next
        });
    }
    Ok(Json(manifest(&state, rows, request.quality).await?))
}

/// What a playlist kept offline holds: its titles the caller may download, in its order.
#[utoipa::path(post, path = "/offline/playlists/{id}", operation_id = "offline_playlist", tag = "offline",
    params(("id" = i64, Path, description = "Playlist id")),
    request_body = OfflineRequest,
    responses((status = 200, body = OfflineManifest), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn playlist(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(request): ApiJson<OfflineRequest>,
) -> Result<Json<OfflineManifest>, ApiError> {
    downloads_allowed(&current)?;
    let Json(rows) = crate::api::playlists::playable(
        State(state.clone()),
        current,
        ApiPath(id),
        ApiQuery(PlayableQuery { shuffle: false }),
    )
    .await?;
    Ok(Json(manifest(&state, rows, request.quality).await?))
}
