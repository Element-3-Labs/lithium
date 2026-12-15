//! Account management for the owner and admins.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::api::me::{ProfileFields, apply_profile, remote_has_no_password};
use crate::api::session::is_unique_violation;
use crate::auth::Admin;
use crate::auth::{self, CurrentUser, NOW, RequestPermission, Role, USER_COLUMNS, User, UserKind};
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
    /// PIN for switching to this profile on shared devices (4 to 8 digits); empty removes it.
    pub pin: Option<String>,
    /// Kids profile: highest minimum age shown (0 to 21), or null for no limit.
    /// Only for role `user`; becoming an admin clears it.
    #[serde(default, deserialize_with = "present")]
    #[schema(value_type = Option<i64>)]
    pub max_age: Option<Option<i64>>,
    /// Whether they may ask for titles: `none`, `allowed` (an admin accepts) or `auto`.
    pub requests: Option<RequestPermission>,
    /// Whether they may download media (when the server allows downloads).
    pub downloads: Option<bool>,
    /// Whether they may use the server's AI models; without it, only a model of their own.
    pub server_ai: Option<bool>,
    /// Titles tagged with any of these stay hidden (also an episode whose show has the tag).
    /// Only for role `user`.
    pub blocked_tags: Option<Vec<String>>,
    /// When set, only movies and shows tagged with one of these are shown; null removes it.
    #[serde(default, deserialize_with = "present")]
    #[schema(value_type = Option<Vec<String>>)]
    pub allowed_tags: Option<Option<Vec<String>>>,
    /// Viewing hours (server time): outside them nothing plays; null removes them.
    #[serde(default, deserialize_with = "present")]
    #[schema(value_type = Option<Vec<crate::parental::Window>>)]
    pub schedule: Option<Option<Vec<crate::parental::Window>>>,
    #[serde(flatten)]
    pub profile: ProfileFields,
}

/// Tells a field sent as `null` (`Some(None)`) from a missing one (`None`).
fn present<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
) -> Result<Option<Option<T>>, D::Error> {
    Option::<T>::deserialize(d).map(Some)
}

async fn find(state: &AppState, id: i64) -> Result<User, ApiError> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {USER_COLUMNS} FROM users WHERE id = ?"
    )))
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)
}

/// Profiles follow their account holder: they aren't changed on their own.
fn not_a_profile(target: &User) -> Result<(), ApiError> {
    if target.profile_of.is_some() {
        return Err(ApiError::BadRequest(
            "profiles are managed by their account holder".into(),
        ));
    }
    Ok(())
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
pub async fn list(State(state): State<AppState>, _: Admin) -> Result<Json<Vec<User>>, ApiError> {
    let users = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {USER_COLUMNS} FROM users ORDER BY id"
    )))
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
    _: Admin,
    ApiJson(body): ApiJson<CreateUser>,
) -> Result<(StatusCode, Json<User>), ApiError> {
    no_owner_role(body.role)?;
    auth::validate_username(&body.username)?;
    let display_name = auth::validate_display_name(&body.display_name)?;
    auth::validate_password(&body.password)?;
    let hash = auth::hash_password(body.password).await?;

    let user = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "INSERT INTO users (username, display_name, password_hash, role, created_at)
         VALUES (?, ?, ?, ?, {NOW}) RETURNING {USER_COLUMNS}"
    )))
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
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<User>, ApiError> {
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
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<UpdateUser>,
) -> Result<Json<User>, ApiError> {
    let target = find(&state, id).await?;
    not_a_profile(&target)?;
    if target.role == Role::Owner && current.user.role != Role::Owner {
        return Err(ApiError::Forbidden);
    }
    no_owner_role(body.role)?;
    if target.kind == UserKind::Remote {
        if body.password.is_some() || body.pin.is_some() {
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

    let role = body.role.unwrap_or(target.role);
    let max_age = match body.max_age {
        Some(Some(_)) if role != Role::User => {
            return Err(ApiError::BadRequest(
                "only people who watch can have an age limit".into(),
            ));
        }
        Some(Some(age)) if !(0..=21).contains(&age) => {
            return Err(ApiError::BadRequest("max_age must be 0 to 21".into()));
        }
        Some(limit) => limit,
        None if role != Role::User => None,
        None => target.max_age,
    };
    let limits = role == Role::User;
    if !limits
        && (body.blocked_tags.as_ref().is_some_and(|t| !t.is_empty())
            || matches!(body.allowed_tags, Some(Some(_)))
            || matches!(body.schedule, Some(Some(_))))
    {
        return Err(ApiError::BadRequest(
            "only people who watch can have tag limits or viewing hours".into(),
        ));
    }
    let blocked_tags = match &body.blocked_tags {
        Some(tags) => crate::parental::clean_tags(tags)?,
        None if limits => target.blocked_tags.clone(),
        None => Vec::new(),
    };
    let allowed_tags = match &body.allowed_tags {
        Some(Some(tags)) => Some(crate::parental::clean_tags(tags)?),
        Some(None) => None,
        None if limits => target.allowed_tags.clone(),
        None => None,
    };
    let schedule = match body.schedule {
        Some(Some(windows)) => {
            crate::parental::check_schedule(&windows)?;
            Some(windows)
        }
        Some(None) => None,
        None if limits => target.schedule.clone(),
        None => None,
    };
    if let Some(pin) = body.pin.as_deref().filter(|pin| !pin.is_empty()) {
        crate::api::profiles::validate_pin(pin)?;
    }
    let mut synced = body.profile.synced();
    if body.pin.is_some() {
        synced.push("pin");
    }
    let mut tx = crate::db::begin_write(&state.db).await?;
    apply_profile(&mut tx, &target, body.profile).await?;
    if let Some(pin) = body.pin {
        crate::api::profiles::store_pin(&mut tx, id, Some(pin).filter(|pin| !pin.is_empty()))
            .await?;
    }
    let user = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "UPDATE users SET display_name = coalesce(?, display_name), role = coalesce(?, role),
                          password_hash = coalesce(?, password_hash), max_age = ?,
                          requests = coalesce(?, requests), downloads = coalesce(?, downloads),
                          server_ai = coalesce(?, server_ai),
                          blocked_tags = ?, allowed_tags = ?, schedule = ?
         WHERE id = ? RETURNING {USER_COLUMNS}"
    )))
    .bind(display_name)
    .bind(body.role)
    .bind(&hash)
    .bind(max_age)
    .bind(body.requests)
    .bind(body.downloads)
    .bind(body.server_ai)
    .bind(sqlx::types::Json(&blocked_tags))
    .bind(allowed_tags.as_ref().map(sqlx::types::Json))
    .bind(schedule.as_ref().map(sqlx::types::Json))
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    if hash.is_some() {
        sqlx::query("DELETE FROM sessions WHERE user_id = ?")
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    crate::api::profiles::cap(&mut tx, id).await?;
    tx.commit().await?;
    if synced.contains(&"content_language") {
        state.metadata.request(); // fetches descriptions in the new language
    }
    if !synced.is_empty() {
        crate::sync::stamp_settings(&state, id, &synced).await?;
    }
    Ok(Json(user))
}

/// Deletes an account, and its profiles, and signs them out everywhere.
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
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    let target = find(&state, id).await?;
    not_a_profile(&target)?;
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

/// Libraries a `user` account can see (owners and admins see all).
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct UserLibraries {
    pub library_ids: Vec<i64>,
}

/// The target of a library-access change: must exist and have role `user`.
async fn watcher(state: &AppState, current: &CurrentUser, id: i64) -> Result<User, ApiError> {
    current.require_admin()?;
    let target = find(state, id).await?;
    not_a_profile(&target)?;
    if target.role != Role::User {
        return Err(ApiError::BadRequest(
            "owners and admins see every library".into(),
        ));
    }
    Ok(target)
}

/// Libraries an account can see.
#[utoipa::path(
    operation_id = "get_user_libraries",
    get,
    path = "/users/{id}/libraries",
    tag = "users",
    params(("id" = i64, Path, description = "User id")),
    responses(
        (status = 200, body = UserLibraries),
        (status = 400, description = "Owner or admin", body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn get_libraries(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<UserLibraries>, ApiError> {
    watcher(&state, &current, id).await?;
    let library_ids = sqlx::query_scalar(
        "SELECT library_id FROM library_access WHERE user_id = ? ORDER BY library_id",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(UserLibraries { library_ids }))
}

/// Replaces the libraries an account can see.
#[utoipa::path(
    operation_id = "set_user_libraries",
    put,
    path = "/users/{id}/libraries",
    tag = "users",
    params(("id" = i64, Path, description = "User id")),
    request_body = UserLibraries,
    responses(
        (status = 200, body = UserLibraries),
        (status = 400, description = "Owner or admin, or unknown library", body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn set_libraries(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(mut body): ApiJson<UserLibraries>,
) -> Result<Json<UserLibraries>, ApiError> {
    watcher(&state, &current, id).await?;
    body.library_ids.sort_unstable();
    body.library_ids.dedup();
    let mut tx = crate::db::begin_write(&state.db).await?;
    sqlx::query("DELETE FROM library_access WHERE user_id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    for library_id in &body.library_ids {
        let inserted = sqlx::query(
            "INSERT INTO library_access (library_id, user_id) SELECT id, ? FROM libraries WHERE id = ?",
        )
        .bind(id)
        .bind(library_id)
        .execute(&mut *tx)
        .await?;
        if inserted.rows_affected() == 0 {
            return Err(ApiError::BadRequest(format!(
                "unknown library {library_id}"
            )));
        }
    }
    crate::api::profiles::cap(&mut tx, id).await?;
    tx.commit().await?;
    Ok(Json(body))
}
