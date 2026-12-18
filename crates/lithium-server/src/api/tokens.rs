//! API tokens: for agents (the MCP endpoint) and scripts. Each acts as the person who made it,
//! limited to its scope (see `auth::Scope`), and is shown once.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{self, CurrentUser, Scope};
use crate::error::{ApiError, ApiJson, ApiPath};

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct ApiToken {
    pub id: i64,
    pub name: String,
    pub scope: Scope,
    pub created_at: String,
    pub last_used_at: String,
    /// When it stops working; null: never.
    pub expires_at: Option<String>,
    /// The profile it acts as; null: the account holder.
    pub profile: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct NewApiToken {
    /// What it's for, like "Claude on my laptop" (1 to 100 characters).
    pub name: String,
    pub scope: Scope,
    /// Days until it expires (1 to 3650); null: never.
    pub expires_days: Option<u32>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct CreatedApiToken {
    #[serde(flatten)]
    pub token: ApiToken,
    /// The token itself: shown this once only.
    pub secret: String,
}

/// Tokens are made and revoked from a signed-in device, never with another token.
pub(crate) fn from_device(current: &CurrentUser) -> Result<(), ApiError> {
    match current.scope {
        None => Ok(()),
        Some(_) => Err(ApiError::Rejected(
            StatusCode::FORBIDDEN,
            "API tokens are managed from a signed-in app, not with a token".into(),
        )),
    }
}

/// The signed-in person's API tokens, and their profiles' (never the tokens themselves).
#[utoipa::path(operation_id = "list_api_tokens", get, path = "/me/tokens", tag = "me", responses((status = 200, body = Vec<ApiToken>)))]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<ApiToken>>, ApiError> {
    Ok(Json(
        sqlx::query_as(
            "SELECT s.id, s.name, s.scope, s.created_at, s.last_used_at, s.expires_at,
                    CASE WHEN s.user_id = ?1 THEN NULL ELSE u.display_name END AS profile
             FROM sessions s JOIN users u ON u.id = s.user_id
             WHERE s.kind = 'api' AND (s.user_id = ?1 OR u.profile_of = ?1)
             ORDER BY s.created_at DESC",
        )
        .bind(current.user.id)
        .fetch_all(&state.db)
        .await?,
    ))
}

/// Makes an API token; the response carries it once.
#[utoipa::path(operation_id = "create_api_token", post, path = "/me/tokens", tag = "me", request_body = NewApiToken,
    responses((status = 201, body = CreatedApiToken), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn create(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<NewApiToken>,
) -> Result<(StatusCode, Json<CreatedApiToken>), ApiError> {
    from_device(&current)?;
    if current.user.profile_of.is_some() {
        return Err(ApiError::Rejected(
            StatusCode::FORBIDDEN,
            "profiles have no API tokens: the account holder makes them".into(),
        ));
    }
    let name = body.name.trim();
    if !(1..=100).contains(&name.chars().count()) {
        return Err(ApiError::BadRequest(
            "name must be 1 to 100 characters".into(),
        ));
    }
    if body.expires_days.is_some_and(|d| !(1..=3650).contains(&d)) {
        return Err(ApiError::BadRequest(
            "expires_days must be 1 to 3650".into(),
        ));
    }
    if body.scope == Scope::Manage && !current.is_admin() {
        return Err(ApiError::BadRequest(
            "the manage level is for admins: it runs the server".into(),
        ));
    }
    let (id, secret) = auth::create_api_token(
        &state.db,
        current.user.id,
        name,
        body.scope,
        body.expires_days,
    )
    .await?;
    let token = sqlx::query_as(
        "SELECT id, name, scope, created_at, last_used_at, expires_at, NULL AS profile FROM sessions WHERE id = ?",
    )
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    Ok((StatusCode::CREATED, Json(CreatedApiToken { token, secret })))
}

/// Revokes one of the signed-in person's API tokens.
#[utoipa::path(operation_id = "revoke_api_token", delete, path = "/me/tokens/{id}", tag = "me",
    params(("id" = i64, Path, description = "Token id")),
    responses((status = 204, description = "Token revoked"), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn revoke(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    from_device(&current)?;
    // The holder's own tokens and those of their profiles (agents connected for a profile).
    let result = sqlx::query(
        "DELETE FROM sessions WHERE id = ?1 AND kind = 'api'
           AND user_id IN (SELECT id FROM users WHERE id = ?2 OR profile_of = ?2)",
    )
    .bind(id)
    .bind(current.user.id)
    .execute(&state.db)
    .await?;
    if result.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}
