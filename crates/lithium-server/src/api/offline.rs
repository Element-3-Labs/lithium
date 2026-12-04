//! Keeping titles on a device: what a title or playlist kept offline holds (its manifest), with
//! links the device downloads and resumes, and the metadata it shows without the server.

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
use crate::playback::decide::{self, Capabilities, Method, PlaybackRequest};
use crate::playback::offline::{self as copies, Copy};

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
    /// What the device's player plays: files it can't play as they are get a copy made for it.
    /// Without, the original files (a player that plays anything, like Android's).
    pub capabilities: Option<Capabilities>,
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
    /// Downloads the file, resuming by byte ranges, for 24 hours without other sign-in. Absent
    /// while its copy is being made (`preparing`) or when it failed (`failed`).
    pub url: Option<String>,
    /// Its copy is being made: how far (0–1). Ask again for the manifest to follow it.
    pub preparing: Option<f64>,
    /// Its copy couldn't be made: why.
    pub failed: Option<String>,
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

/// What the device downloads for file `file_id` (of `path`): the file itself, or a copy it can
/// play (made once, shared), when it gave its capabilities.
enum Source {
    File,
    Copy(Copy),
}

async fn source(
    state: &AppState,
    current: &CurrentUser,
    file_id: i64,
    modified: i64,
    request: &OfflineRequest,
    label: crate::playback::offline::Label,
) -> Result<Source, ApiError> {
    let Some(capabilities) = &request.capabilities else {
        return Ok(Source::File);
    };
    let mut capabilities = capabilities.clone();
    // The copy is an MP4 file whatever HLS the device plays: the decision only plans streams.
    capabilities.hls = true;
    let (height, bitrate) = match request.quality {
        Quality::Original => (None, None),
        Quality::P1080 => (Some(1080), Some(8_000_000)),
        Quality::P720 => (Some(720), Some(4_000_000)),
    };
    if let Some(height) = height {
        capabilities.max_height = Some(capabilities.max_height.map_or(height, |h| h.min(height)));
    }
    let playback = PlaybackRequest {
        capabilities,
        max_bitrate: bitrate,
        preferred_audio_language: current.user.audio_language.clone(),
        ..PlaybackRequest::default()
    };
    let file = crate::api::files::visible_file(state, current, file_id).await?;
    let info = crate::api::files::media_info(state, file_id, &file).await?;
    let decision = match decide::decide(&info, &playback) {
        Ok(decision) => decision,
        Err(reason) => return Ok(Source::Copy(Copy::Failed(reason))),
    };
    if decision.method == Method::Direct {
        return Ok(Source::File);
    }
    let path = file.path.to_string_lossy().into_owned();
    let input = state.shares.input(&path);
    let encoders = state.transcoder.encoders().await.clone();
    let key = copies::key(file_id, modified, &decision, quality_name(request.quality));
    Ok(Source::Copy(state.offline_copies.get_or_start(
        &key,
        &state.transcoder.ffmpeg,
        |out| {
            crate::playback::command::mp4_args(
                std::path::Path::new(&input),
                &decision,
                &encoders,
                out,
            )
        },
        info.duration,
        label,
    )))
}

fn quality_name(quality: Quality) -> &'static str {
    match quality {
        Quality::Original => "original",
        Quality::P1080 => "1080p",
        Quality::P720 => "720p",
    }
}

/// The manifest of `rows`: those the person may download, with their first file (or its copy)
/// and a link.
async fn manifest(
    state: &AppState,
    current: &CurrentUser,
    rows: Vec<Playable>,
    request: &OfflineRequest,
) -> Result<OfflineManifest, ApiError> {
    let mut leaves = Vec::new();
    for row in rows.into_iter().filter(|r| r.item.can_download) {
        // The title page's choice: the first file by path.
        let file: Option<(i64, String, i64, i64)> = sqlx::query_as(
            "SELECT id, path, size, modified_at FROM media_files WHERE item_id = ? ORDER BY path LIMIT 1",
        )
        .bind(row.item.id)
        .fetch_optional(&state.db)
        .await?;
        let Some((file_id, path, size, modified)) = file else {
            continue;
        };
        let name = path.rsplit(['/', '\\']).next().unwrap_or(&path).to_owned();
        let version = format!(
            "{file_id}-{modified}-{size}-{}",
            quality_name(request.quality)
        );
        let label = crate::playback::offline::Label {
            title: row.item.title.clone(),
            by: current.user.display_name.clone(),
        };
        let mut leaf = OfflineLeaf {
            item: row,
            file_id,
            size,
            version,
            url: None,
            preparing: None,
            failed: None,
        };
        // Music is kept as its original file (the FLAC as it is), never converted: the app's
        // local server hands it to the player as this server would.
        let source = if leaf.item.item.kind == crate::library::ItemKind::Track {
            Source::File
        } else {
            source(state, current, file_id, modified, request, label).await?
        };
        match source {
            Source::File => leaf.url = Some(link(state, name, path)),
            Source::Copy(Copy::Ready(copy, copy_size)) => {
                leaf.size = copy_size;
                let stem = name
                    .rsplit_once('.')
                    .map_or(name.as_str(), |(stem, _)| stem);
                leaf.url = Some(link(
                    state,
                    format!("{stem}.mp4"),
                    copy.to_string_lossy().into_owned(),
                ));
            }
            Source::Copy(Copy::Preparing(progress)) => leaf.preparing = Some(progress),
            Source::Copy(Copy::Failed(reason)) => leaf.failed = Some(reason),
        }
        leaves.push(leaf);
    }
    Ok(OfflineManifest { leaves })
}

fn link(state: &AppState, name: String, path: String) -> String {
    format!(
        "/api/v1/download/{}",
        state.media_downloads.offline(name, path)
    )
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
    Ok(Json(manifest(&state, &current, rows, &request).await?))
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
        current.clone(),
        ApiPath(id),
        ApiQuery(PlayableQuery { shuffle: false }),
    )
    .await?;
    Ok(Json(manifest(&state, &current, rows, &request).await?))
}
