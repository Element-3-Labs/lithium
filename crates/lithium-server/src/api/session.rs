//! First-run setup, sign-in and sign-out.

use axum::Json;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{self, CurrentUser, NOW, USER_COLUMNS, User};
use crate::error::{ApiError, ApiJson};

const DEFAULT_DEVICE_NAME: &str = "Unnamed device";

/// A new device session.
#[derive(Debug, Serialize, ToSchema)]
pub struct Session {
    /// Device token. Send it as `Authorization: Bearer <token>`.
    pub token: String,
    pub user: User,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct SetupStatus {
    /// True until the owner account exists.
    pub needs_setup: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct SetupRequest {
    pub username: String,
    pub display_name: String,
    pub password: String,
    pub device_name: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct LoginRequest {
    pub username: String,
    pub password: String,
    /// Shown in the device list, e.g. "Living room TV".
    pub device_name: Option<String>,
}

/// Creates a session for `user` and returns it with the session cookie.
/// Named after `device_name`, else the User-Agent. A session of the same account the request
/// still carries (signing in again from the same browser) is replaced, not kept beside it.
pub async fn start_session(
    state: &AppState,
    user: User,
    device_name: Option<String>,
    headers: &HeaderMap,
) -> Result<Response, ApiError> {
    let name = device_name
        .map(|name| name.trim().chars().take(100).collect::<String>())
        .filter(|name| !name.is_empty())
        .or_else(|| {
            headers
                .get(header::USER_AGENT)
                .and_then(|ua| ua.to_str().ok())
                .and_then(auth::device_name_from_user_agent)
        })
        .unwrap_or_else(|| DEFAULT_DEVICE_NAME.into());
    if let Some(previous) = auth::request_token(headers) {
        sqlx::query("DELETE FROM sessions WHERE token_hash = ? AND user_id = ?")
            .bind(auth::token_hash(previous))
            .bind(user.id)
            .execute(&state.db)
            .await?;
    }
    let token = auth::create_session(&state.db, user.id, &name).await?;
    crate::audit::record(
        &state.db,
        Some(user.id),
        &user.username,
        crate::audit::Kind::SignIn,
        "Signed in on",
        Some(&name),
    )
    .await;
    let cookie = auth::session_cookie(&token);
    Ok((
        [(header::SET_COOKIE, cookie)],
        Json(Session { token, user }),
    )
        .into_response())
}

async fn needs_setup(state: &AppState) -> Result<bool, ApiError> {
    let (count,): (i64,) = sqlx::query_as("SELECT count(*) FROM users")
        .fetch_one(&state.db)
        .await?;
    Ok(count == 0)
}

/// Whether the server still needs its owner account.
#[utoipa::path(
    get,
    path = "/setup",
    tag = "auth",
    security(()),
    responses((status = 200, body = SetupStatus))
)]
pub async fn status(State(state): State<AppState>) -> Result<Json<SetupStatus>, ApiError> {
    Ok(Json(SetupStatus {
        needs_setup: needs_setup(&state).await?,
    }))
}

/// Creates the owner account (first run only) and signs it in.
#[utoipa::path(
    post,
    path = "/setup",
    tag = "auth",
    security(()),
    request_body = SetupRequest,
    responses(
        (status = 200, description = "Owner created and signed in", body = Session),
        (status = 400, description = "Invalid input", body = crate::error::Problem),
        (status = 409, description = "Setup already done", body = crate::error::Problem),
    )
)]
pub async fn setup(
    State(state): State<AppState>,
    headers: HeaderMap,
    ApiJson(body): ApiJson<SetupRequest>,
) -> Result<Response, ApiError> {
    let done = || ApiError::Conflict("setup is already done".into());
    if !needs_setup(&state).await? {
        return Err(done());
    }
    auth::validate_username(&body.username)?;
    let display_name = auth::validate_display_name(&body.display_name)?;
    auth::validate_password(&body.password)?;
    let hash = auth::hash_password(body.password).await?;

    // Inserts only while no account exists; the one-owner index guards concurrent setups.
    let inserted: Result<Option<User>, sqlx::Error> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "INSERT INTO users (username, display_name, password_hash, role, created_at)
         SELECT ?, ?, ?, 'owner', {NOW} WHERE NOT EXISTS (SELECT 1 FROM users)
         RETURNING {USER_COLUMNS}"
    )))
    .bind(&body.username)
    .bind(&display_name)
    .bind(&hash)
    .fetch_optional(&state.db)
    .await;
    let user = match inserted {
        Ok(Some(user)) => user,
        Ok(None) => return Err(done()),
        Err(e) if is_unique_violation(&e) => return Err(done()),
        Err(e) => return Err(e.into()),
    };
    tracing::info!(username = %user.username, "owner account created");
    start_session(&state, user, body.device_name, &headers).await
}

/// Signs in and creates a device session.
#[utoipa::path(
    post,
    path = "/auth/login",
    tag = "auth",
    security(()),
    request_body = LoginRequest,
    responses(
        (status = 200, description = "Signed in; also sets the session cookie", body = Session),
        (status = 401, description = "Wrong username or password", body = crate::error::Problem),
        (status = 429, description = "Too many failed attempts", body = crate::error::Problem),
    )
)]
pub async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    ApiJson(body): ApiJson<LoginRequest>,
) -> Result<Response, ApiError> {
    state.throttle.check(&body.username)?;
    let row: Option<(i64, String)> =
        sqlx::query_as(
            "SELECT id, password_hash FROM users WHERE username = ? AND kind = 'local' AND profile_of IS NULL",
        )
            .bind(&body.username)
            .fetch_optional(&state.db)
            .await?;
    let (id, hash) = row.unzip();
    if !auth::verify_password(body.password, hash).await {
        state.throttle.failed(&body.username);
        // shortcut: failures with unknown names are kept too (the throttle caps each name, not their number); a flood fills the 90 days' table.
        crate::audit::record(
            &state.db,
            id,
            &body.username,
            crate::audit::Kind::SignIn,
            "Failed to sign in",
            None,
        )
        .await;
        return Err(ApiError::Unauthorized);
    }
    state.throttle.succeeded(&body.username);
    let user: User = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {USER_COLUMNS} FROM users WHERE id = ?"
    )))
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    start_session(&state, user, body.device_name, &headers).await
}

/// Signs out the current device.
#[utoipa::path(
    post,
    path = "/auth/logout",
    tag = "auth",
    responses((status = 204, description = "Signed out; clears the session cookie"))
)]
pub async fn logout(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Response, ApiError> {
    sqlx::query("DELETE FROM sessions WHERE id = ?")
        .bind(current.session_id)
        .execute(&state.db)
        .await?;
    Ok((
        StatusCode::NO_CONTENT,
        [(header::SET_COOKIE, auth::clear_cookie())],
    )
        .into_response())
}

pub fn is_unique_violation(error: &sqlx::Error) -> bool {
    error
        .as_database_error()
        .is_some_and(|e| e.is_unique_violation())
}
