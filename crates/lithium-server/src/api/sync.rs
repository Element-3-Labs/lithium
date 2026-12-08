//! The signed-in person's own data as stamped entries, for apps keeping it on every server they
//! use (see `crate::sync`).

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiQuery};
use crate::sync::{Entry, PAGE};

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct SyncQuery {
    /// The last `seq` read; entries changed after it are returned (0 or absent: all).
    pub after: Option<i64>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct SyncPage {
    /// In the order they changed, at most 1000.
    pub entries: Vec<Entry>,
    /// The `seq` to ask after next time.
    pub seq: i64,
    /// More entries follow: ask again after `seq`.
    pub more: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct SyncPush {
    /// At most 1000.
    pub entries: Vec<Entry>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct SyncPushed {
    /// How many entries were newer than this server's and kept.
    pub kept: usize,
}

/// The signed-in person's entries changed after `after`.
#[utoipa::path(get, path = "/me/sync", operation_id = "get_my_sync", tag = "me", params(SyncQuery),
    responses((status = 200, body = SyncPage)))]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<SyncQuery>,
) -> Result<Json<SyncPage>, ApiError> {
    let after = query.after.unwrap_or(0).max(0);
    let entries = crate::sync::read(&state.db, current.user.id, after).await?;
    Ok(Json(SyncPage {
        seq: entries.last().map_or(after, |e| e.seq),
        more: entries.len() as i64 == PAGE,
        entries,
    }))
}

/// Gives this server entries from the person's other servers: each is kept, and applied to their
/// data, only when newer than the one here. Invalid and unknown entries are skipped.
#[utoipa::path(put, path = "/me/sync", operation_id = "put_my_sync", tag = "me", request_body = SyncPush,
    responses((status = 200, body = SyncPushed), (status = 400, body = crate::error::Problem)))]
pub async fn put(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<SyncPush>,
) -> Result<Json<SyncPushed>, ApiError> {
    if body.entries.len() as i64 > PAGE {
        return Err(ApiError::BadRequest(format!(
            "at most {PAGE} entries at once"
        )));
    }
    let kept = crate::sync::apply(&state, &current.user, &body.entries).await?;
    Ok(Json(SyncPushed { kept }))
}
