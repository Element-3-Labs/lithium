//! Account management for the owner and admins.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::Deserialize;
use utoipa::ToSchema;

use crate::AppState;
use crate::api::me::{ProfileFields, apply_profile, remote_has_no_password};
use crate::api::session::is_unique_violation;
use crate::auth::{self, CurrentUser, NOW, Role, USER_COLUMNS, User, UserKind};
use crate::error::{ApiError, ApiJson, ApiPath};

#[derive(Debug, Deserialize, ToSchema)]
pub struct CreateUser {
    pub username: String,
    pub display_name: String,
    pub password: String,
    /// `admin` or `user` (default).
    pub role: Option<Role>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateUser {
    pub display_name: Option<String>,
    /// `admin` or `user`. The owner's role cannot change; remote accounts are always `user`.
    pub role: Option<Role>,
    /// New password; signs the account out everywhere. Not for remote accounts.
    pub password: Option<String>,
    #[serde(flatten)]
    pub profile: ProfileFields,
}

async fn find(state: &AppState, id: i64) -> Result<User, ApiError> {
    sqlx::query_as(&format!("SELECT {USER_COLUMNS} FROM users WHERE id = ?"))
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError::NotFound)
}

fn no_owner_role(role: Option<Role>) -> Result<(), ApiError> {
    if role == Some(Role::Owner) {
        return Err(ApiError::BadRequest("role must be admin or user".into()));
    }
    Ok(())
}

/// All accounts.
#[utoipa::path(
    operation_id = "list_users",
    get,
    path = "/users",
    tag = "users",
    responses((status = 200, body = Vec<User>), (status = 403, body = crate::error::Problem))
)]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<User>>, ApiError> {
    current.require_admin()?;
    let users = sqlx::query_as(&format!("SELECT {USER_COLUMNS} FROM users ORDER BY id"))
        .fetch_all(&state.db)
        .await?;
    Ok(Json(users))
}

/// Creates an account.
#[utoipa::path(
    operation_id = "create_user",
    post,
    path = "/users",
    tag = "users",
    request_body = CreateUser,
    responses(
        (status = 201, body = User),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 409, description = "Username taken", body = crate::error::Problem),
    )
)]
pub async fn create(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<CreateUser>,
) -> Result<(StatusCode, Json<User>), ApiError> {
    current.require_admin()?;
    no_owner_role(body.role)?;
    auth::validate_username(&body.username)?;
    let display_name = auth::validate_display_name(&body.display_name)?;
    auth::validate_password(&body.password)?;
    let hash = auth::hash_password(body.password).await?;

    let user = sqlx::query_as(&format!(
        "INSERT INTO users (username, display_name, password_hash, role, created_at)
         VALUES (?, ?, ?, ?, {NOW}) RETURNING {USER_COLUMNS}"
    ))
    .bind(&body.username)
    .bind(display_name)
    .bind(hash)
    .bind(body.role.unwrap_or(Role::User))
    .fetch_one(&state.db)
    .await
    .map_err(|e| {
        if is_unique_violation(&e) {
            ApiError::Conflict("username is already taken".into())
        } else {
            e.into()
        }
    })?;
    Ok((StatusCode::CREATED, Json(user)))
}

/// One account.
#[utoipa::path(
    operation_id = "get_user",
    get,
    path = "/users/{id}",
    tag = "users",
    params(("id" = i64, Path, description = "User id")),
    responses((status = 200, body = User), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem))
)]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<User>, ApiError> {
    current.require_admin()?;
    Ok(Json(find(&state, id).await?))
}

/// Updates an account's display name, role, password or profile details.
#[utoipa::path(
    operation_id = "update_user",
    patch,
    path = "/users/{id}",
    tag = "users",
    params(("id" = i64, Path, description = "User id")),
    request_body = UpdateUser,
    responses(
        (status = 200, body = User),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn update(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<UpdateUser>,
) -> Result<Json<User>, ApiError> {
    current.require_admin()?;
    let target = find(&state, id).await?;
    if target.role == Role::Owner && current.user.role != Role::Owner {
        return Err(ApiError::Forbidden);
    }
    no_owner_role(body.role)?;
    if target.kind == UserKind::Remote {
        if body.password.is_some() {
            return Err(remote_has_no_password());
        }
        if body.role.is_some_and(|role| role != Role::User) {
            return Err(ApiError::BadRequest(
                "accounts from another server are always role user".into(),
            ));
        }
    }
    if target.role == Role::Owner && body.role.is_some() {
        return Err(ApiError::BadRequest(
            "the owner's role cannot be changed".into(),
        ));
    }
    let display_name = body
        .display_name
        .as_deref()
        .map(auth::validate_display_name)
        .transpose()?;
    let hash = match body.password {
        Some(password) => {
            auth::validate_password(&password)?;
            Some(auth::hash_password(password).await?)
        }
        None => None,
    };

    let mut tx = state.db.begin().await?;
    apply_profile(&mut tx, &target, body.profile).await?;
    let user = sqlx::query_as(&format!(
        "UPDATE users SET display_name = coalesce(?, display_name), role = coalesce(?, role),
                          password_hash = coalesce(?, password_hash)
         WHERE id = ? RETURNING {USER_COLUMNS}"
    ))
    .bind(display_name)
    .bind(body.role)
    .bind(&hash)
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    if hash.is_some() {
        sqlx::query("DELETE FROM sessions WHERE user_id = ?")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(Json(user))
}

/// Deletes an account and signs it out everywhere.
#[utoipa::path(
    operation_id = "delete_user",
    delete,
    path = "/users/{id}",
    tag = "users",
    params(("id" = i64, Path, description = "User id")),
    responses(
        (status = 204, description = "Account deleted"),
        (status = 400, description = "Owner or own account", body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn delete(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    current.require_admin()?;
    let target = find(&state, id).await?;
    if target.role == Role::Owner {
        return Err(ApiError::BadRequest(
            "the owner account cannot be deleted".into(),
        ));
    }
    if target.id == current.user.id {
        return Err(ApiError::BadRequest(
            "you cannot delete your own account".into(),
        ));
    }
    sqlx::query("DELETE FROM users WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
