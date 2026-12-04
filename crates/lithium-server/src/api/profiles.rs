//! PINs and profile switching on shared devices (the living-room TV).

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::Response;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::api::session::start_session;
use crate::auth::{self, CurrentUser, SWITCHABLE, USER_COLUMNS, User, UserKind};
use crate::error::{ApiError, ApiJson};

/// 4 to 8 digits.
pub fn validate_pin(pin: &str) -> Result<(), ApiError> {
    if (4..=8).contains(&pin.len()) && pin.chars().all(|c| c.is_ascii_digit()) {
        Ok(())
    } else {
        Err(ApiError::BadRequest("the PIN must be 4 to 8 digits".into()))
    }
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct SetPin {
    pub pin: String,
    /// The account password, to confirm it's really you.
    pub password: String,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct RemovePin {
    pub password: String,
}

/// A profile on the shared-device switcher.
#[derive(Debug, Serialize, ToSchema)]
pub struct Profile {
    pub id: i64,
    /// Global id; apps derive the initials colour from it.
    pub uid: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    /// Whether switching asks for a PIN.
    pub has_pin: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct SwitchProfile {
    pub user_id: i64,
    pub pin: Option<String>,
    /// Defaults to the current device's name.
    pub device_name: Option<String>,
}

/// SQL condition (on `users`, binding the caller's id): in the caller's household, or both in none.
const SAME_HOUSEHOLD: &str =
    "users.household_id IS (SELECT me.household_id FROM users me WHERE me.id = ?)";

fn require_local(current: &CurrentUser) -> Result<(), ApiError> {
    if current.user.kind == UserKind::Local {
        Ok(())
    } else {
        Err(ApiError::Forbidden)
    }
}

/// Errors with 403 unless `password` is the signed-in account's password.
async fn confirm_password(
    state: &AppState,
    current: &CurrentUser,
    password: String,
) -> Result<(), ApiError> {
    require_local(current)?;
    let (hash,): (Option<String>,) = sqlx::query_as("SELECT password_hash FROM users WHERE id = ?")
        .bind(current.user.id)
        .fetch_one(&state.db)
        .await?;
    if auth::verify_password(password, hash).await {
        Ok(())
    } else {
        Err(ApiError::Forbidden)
    }
}

/// Stores a PIN hash for `user_id`, or removes it.
pub(crate) async fn store_pin(
    conn: &mut sqlx::SqliteConnection,
    user_id: i64,
    pin: Option<String>,
) -> Result<(), ApiError> {
    let hash = match pin {
        Some(pin) => {
            validate_pin(&pin)?;
            Some(auth::hash_password(pin).await?)
        }
        None => None,
    };
    sqlx::query("UPDATE users SET pin_hash = ? WHERE id = ?")
        .bind(hash)
        .bind(user_id)
        .execute(conn)
        .await?;
    Ok(())
}

/// Sets or changes the PIN used to switch to this profile on shared devices.
#[utoipa::path(
    operation_id = "set_my_pin",
    put,
    path = "/me/pin",
    tag = "me",
    request_body = SetPin,
    responses(
        (status = 204, description = "PIN set"),
        (status = 400, body = crate::error::Problem),
        (status = 403, description = "Wrong password, or not a local account", body = crate::error::Problem),
    )
)]
pub async fn set_pin(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<SetPin>,
) -> Result<StatusCode, ApiError> {
    validate_pin(&body.pin)?;
    confirm_password(&state, &current, body.password).await?;
    store_pin(
        &mut *state.db.acquire().await?,
        current.user.id,
        Some(body.pin),
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Removes the PIN; the profile leaves the shared-device switcher.
#[utoipa::path(
    operation_id = "delete_my_pin",
    delete,
    path = "/me/pin",
    tag = "me",
    request_body = RemovePin,
    responses(
        (status = 204, description = "PIN removed"),
        (status = 403, description = "Wrong password", body = crate::error::Problem),
    )
)]
pub async fn remove_pin(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<RemovePin>,
) -> Result<StatusCode, ApiError> {
    confirm_password(&state, &current, body.password).await?;
    store_pin(&mut *state.db.acquire().await?, current.user.id, None).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Profiles this device can switch to without a password: local accounts with a PIN.
#[utoipa::path(
    operation_id = "list_profiles",
    get,
    path = "/profiles",
    tag = "auth",
    responses(
        (status = 200, body = Vec<Profile>),
        (status = 403, description = "Not a local account", body = crate::error::Problem),
    )
)]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<Profile>>, ApiError> {
    require_local(&current)?;
    let users: Vec<User> = sqlx::query_as(&format!(
        "SELECT {USER_COLUMNS} FROM users WHERE {SWITCHABLE} AND users.id != ? AND {SAME_HOUSEHOLD}
         ORDER BY users.display_name COLLATE NOCASE"
    ))
    .bind(current.user.id)
    .bind(current.user.id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(
        users
            .into_iter()
            .map(|u| Profile {
                id: u.id,
                uid: u.uid,
                display_name: u.display_name,
                avatar_url: u.avatar_url,
                has_pin: u.has_pin,
            })
            .collect(),
    ))
}

/// Switches this device to another profile: checks its PIN, then replaces the device's session.
#[utoipa::path(
    operation_id = "switch_profile",
    post,
    path = "/auth/switch",
    tag = "auth",
    request_body = SwitchProfile,
    responses(
        (status = 200, description = "Signed in as the profile; also sets the session cookie", body = crate::api::session::Session),
        (status = 401, description = "Wrong PIN, or not a switchable profile", body = crate::error::Problem),
        (status = 403, description = "Not a local account", body = crate::error::Problem),
        (status = 429, body = crate::error::Problem),
    )
)]
pub async fn switch(
    State(state): State<AppState>,
    current: CurrentUser,
    headers: axum::http::HeaderMap,
    ApiJson(body): ApiJson<SwitchProfile>,
) -> Result<Response, ApiError> {
    require_local(&current)?;
    let key = format!("pin:{}", body.user_id);
    state.throttle.check(&key)?;
    let target: Option<(Option<String>,)> = sqlx::query_as(&format!(
        "SELECT users.pin_hash FROM users WHERE users.id = ? AND {SWITCHABLE} AND {SAME_HOUSEHOLD}"
    ))
    .bind(body.user_id)
    .bind(current.user.id)
    .fetch_optional(&state.db)
    .await?;
    let allowed = match target {
        Some((Some(hash),)) => {
            auth::verify_password(body.pin.unwrap_or_default(), Some(hash)).await
        }
        Some((None,)) => true,
        None => false,
    };
    if !allowed {
        state.throttle.failed(&key);
        return Err(ApiError::Unauthorized);
    }
    state.throttle.succeeded(&key);

    let device_name = match body.device_name {
        Some(name) => Some(name),
        None => {
            sqlx::query_scalar("SELECT name FROM sessions WHERE id = ?")
                .bind(current.session_id)
                .fetch_optional(&state.db)
                .await?
        }
    };
    let user: User = sqlx::query_as(&format!(
        "SELECT {USER_COLUMNS} FROM users WHERE users.id = ?"
    ))
    .bind(body.user_id)
    .fetch_one(&state.db)
    .await?;
    let response = start_session(&state, user, device_name, &headers).await?;
    sqlx::query("DELETE FROM sessions WHERE id = ?")
        .bind(current.session_id)
        .execute(&state.db)
        .await?;
    Ok(response)
}
