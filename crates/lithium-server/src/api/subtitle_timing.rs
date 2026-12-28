//! A playback session's subtitle track timing: read, set by hand, reset, synced to the voices.
//! Shared by everyone on the server; changed through one's own session's track.

use std::sync::Arc;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::Deserialize;
use utoipa::ToSchema;

use crate::AppState;
use crate::api::stream::{subtitle_key, subtitle_track};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::playback::session::Session;
use crate::subtitles::timing::{self, Source, Timing};

/// The session, if it's this person's: someone else's is not found.
fn own_session(
    state: &AppState,
    current: &CurrentUser,
    id: &str,
) -> Result<Arc<Session>, ApiError> {
    state
        .transcoder
        .get(id)
        .filter(|s| s.user_id == current.user.id && s.file_id > 0)
        .ok_or(ApiError::NotFound)
}

/// The track's timing; `null` when it has none.
#[utoipa::path(get, path = "/playback/{session}/subtitles/{name}/timing", tag = "playback",
    operation_id = "subtitle_timing",
    params(("session" = String, Path, description = "Session id"), ("name" = String, Path, description = "The track's name, as in its URL (`x0`, `3`)")),
    responses((status = 200, body = Option<Timing>), (status = 404, body = crate::error::Problem)))]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath((id, name)): ApiPath<(String, String)>,
) -> Result<Json<Option<Timing>>, ApiError> {
    let session = own_session(&state, &current, &id)?;
    let track = subtitle_key(&state, &session, &name).await?;
    Ok(Json(timing::get(&state.db, session.file_id, &track).await?))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct SetOffset {
    /// Milliseconds; positive shows the cues later (at most ten minutes either way).
    pub offset_ms: i64,
}

/// Sets the track's offset by hand (its speed, if synced, stays).
#[utoipa::path(put, path = "/playback/{session}/subtitles/{name}/timing", tag = "playback",
    operation_id = "set_subtitle_timing",
    params(("session" = String, Path, description = "Session id"), ("name" = String, Path, description = "The track's name, as in its URL")),
    request_body = SetOffset,
    responses((status = 200, body = Timing), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn set(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath((id, name)): ApiPath<(String, String)>,
    ApiJson(body): ApiJson<SetOffset>,
) -> Result<Json<Timing>, ApiError> {
    if body.offset_ms.abs() > 600_000 {
        return Err(ApiError::BadRequest(
            "An offset is at most ten minutes either way.".into(),
        ));
    }
    let session = own_session(&state, &current, &id)?;
    let track = subtitle_key(&state, &session, &name).await?;
    let speed = timing::get(&state.db, session.file_id, &track)
        .await?
        .map_or(1.0, |t| t.speed);
    let timing = Timing {
        offset_ms: body.offset_ms,
        speed,
        source: Source::Hand,
    };
    timing::set(&state.db, session.file_id, &track, timing).await?;
    Ok(Json(timing))
}

/// Removes the track's timing: it's served as the file has it.
#[utoipa::path(delete, path = "/playback/{session}/subtitles/{name}/timing", tag = "playback",
    operation_id = "reset_subtitle_timing",
    params(("session" = String, Path, description = "Session id"), ("name" = String, Path, description = "The track's name, as in its URL")),
    responses((status = 204, description = "Reset"), (status = 404, body = crate::error::Problem)))]
pub async fn reset(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath((id, name)): ApiPath<(String, String)>,
) -> Result<StatusCode, ApiError> {
    let session = own_session(&state, &current, &id)?;
    let track = subtitle_key(&state, &session, &name).await?;
    timing::clear(&state.db, session.file_id, &track).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct SyncTrack {
    /// Sync even when the track has a timing already (one set by hand included).
    #[serde(default)]
    pub again: bool,
}

/// Syncs the track to the voices and answers its timing (`unmatched` when nothing lined up). A
/// track with a timing already answers it at once, unless asked `again`.
#[utoipa::path(post, path = "/playback/{session}/subtitles/{name}/sync", tag = "playback",
    operation_id = "sync_subtitle",
    params(("session" = String, Path, description = "Session id"), ("name" = String, Path, description = "The track's name, as in its URL")),
    request_body = SyncTrack,
    responses((status = 200, body = Timing), (status = 404, body = crate::error::Problem)))]
pub async fn sync(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath((id, name)): ApiPath<(String, String)>,
    ApiJson(body): ApiJson<SyncTrack>,
) -> Result<Json<Timing>, ApiError> {
    let again = body.again;
    let session = own_session(&state, &current, &id)?;
    let track = subtitle_key(&state, &session, &name).await?;
    if !again && let Some(timing) = timing::get(&state.db, session.file_id, &track).await? {
        return Ok(Json(timing));
    }
    let (_, text) = subtitle_track(&state, &session, &name).await?;
    let timing = crate::subtitles::sync::sync_track(
        &state,
        session.file_id,
        session.source(),
        &track,
        &text,
    )
    .await
    .map_err(ApiError::Internal)?;
    Ok(Json(timing))
}
