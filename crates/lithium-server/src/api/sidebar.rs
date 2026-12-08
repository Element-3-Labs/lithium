//! A person's sidebar: the order of its entries, the hidden ones, and whether Playlists is open.
//! Kept with the account so it follows the person to every device.

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson};

/// The most entries kept, and the longest id.
const MAX_ENTRIES: usize = 500;
const MAX_ID: usize = 120;

#[derive(Debug, Default, Serialize, Deserialize, ToSchema)]
pub struct Sidebar {
    /// Entry ids in the person's order (`home`, `playlists`, `lib:<server key>:<id>`); others follow.
    #[serde(default)]
    pub order: Vec<String>,
    /// Entry ids not shown.
    #[serde(default)]
    pub hidden: Vec<String>,
    /// Whether the Playlists group is open.
    #[serde(default = "open")]
    pub playlists_open: bool,
}

fn open() -> bool {
    true
}

pub(crate) fn validate(sidebar: &Sidebar) -> Result<(), ApiError> {
    let ids = sidebar.order.iter().chain(&sidebar.hidden);
    if sidebar.order.len() > MAX_ENTRIES || sidebar.hidden.len() > MAX_ENTRIES {
        return Err(ApiError::BadRequest(format!(
            "at most {MAX_ENTRIES} entries"
        )));
    }
    for id in ids {
        if id.is_empty() || id.len() > MAX_ID {
            return Err(ApiError::BadRequest(format!(
                "entry ids are 1 to {MAX_ID} characters"
            )));
        }
    }
    Ok(())
}

/// The signed-in person's sidebar (the default until they arrange it).
#[utoipa::path(get, path = "/me/sidebar", operation_id = "get_my_sidebar", tag = "me", responses((status = 200, body = Sidebar)))]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Sidebar>, ApiError> {
    let saved: Option<String> = sqlx::query_scalar("SELECT sidebar FROM users WHERE id = ?")
        .bind(current.user.id)
        .fetch_one(&state.db)
        .await?;
    Ok(Json(
        saved
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or(Sidebar {
                playlists_open: true,
                ..Sidebar::default()
            }),
    ))
}

/// Saves the signed-in person's sidebar.
#[utoipa::path(put, path = "/me/sidebar", operation_id = "put_my_sidebar", tag = "me", request_body = Sidebar,
    responses((status = 200, body = Sidebar), (status = 400, body = crate::error::Problem)))]
pub async fn put(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<Sidebar>,
) -> Result<Json<Sidebar>, ApiError> {
    validate(&body)?;
    sqlx::query("UPDATE users SET sidebar = ? WHERE id = ?")
        .bind(serde_json::to_string(&body).map_err(anyhow::Error::from)?)
        .bind(current.user.id)
        .execute(&state.db)
        .await?;
    crate::sync::stamp_settings(&state, current.user.id, &["sidebar"]).await?;
    Ok(Json(body))
}
