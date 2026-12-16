//! The signed-in user's own profile, password and devices.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::api::session::is_unique_violation;
use crate::auth::{self, CurrentUser, Role, SubtitleMode, USER_COLUMNS, User, UserKind};
use crate::error::{ApiError, ApiJson, ApiPath};

#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateMe {
    pub display_name: Option<String>,
    /// Show paths, ids and expert settings in the UI.
    pub advanced: Option<bool>,
    /// Hide the setup checklist.
    pub setup_dismissed: Option<bool>,
    /// Show this person's avatar to others on what they watched.
    pub share_activity: Option<bool>,
    /// Keep finished titles in Later (by default they leave it).
    pub keep_finished_in_later: Option<bool>,
    #[serde(flatten)]
    pub profile: ProfileFields,
}

/// Profile details editable by the account itself and by admins.
/// Omitted fields keep their value; an empty string clears one.
#[derive(Debug, Default, Deserialize, ToSchema)]
pub struct ProfileFields {
    /// Contact email, unique on this server. Not for accounts from another server.
    pub email: Option<String>,
    /// Preferred audio language, ISO 639-2 (e.g. `fre`).
    pub audio_language: Option<String>,
    pub subtitle_mode: Option<SubtitleMode>,
    /// Preferred subtitle language, ISO 639-2.
    pub subtitle_language: Option<String>,
    /// Language they speak, like `fr-FR`.
    pub spoken_language: Option<String>,
    /// Language of descriptions and metadata, like `fr-FR`.
    pub content_language: Option<String>,
}

impl ProfileFields {
    /// The synced settings these fields change (see `crate::sync`).
    pub(crate) fn synced(&self) -> Vec<&'static str> {
        [
            ("email", self.email.is_some()),
            ("audio_language", self.audio_language.is_some()),
            ("subtitle_mode", self.subtitle_mode.is_some()),
            ("subtitle_language", self.subtitle_language.is_some()),
            ("spoken_language", self.spoken_language.is_some()),
            ("content_language", self.content_language.is_some()),
        ]
        .into_iter()
        .filter_map(|(name, set)| set.then_some(name))
        .collect()
    }
}

/// Validates and stores `fields` for `user` (inside the caller's transaction).
pub(crate) async fn apply_profile(
    conn: &mut sqlx::SqliteConnection,
    user: &User,
    fields: ProfileFields,
) -> Result<(), ApiError> {
    let email = fields
        .email
        .as_deref()
        .map(auth::validate_email)
        .transpose()?;
    if user.kind == UserKind::Remote && matches!(email, Some(Some(_))) {
        return Err(ApiError::BadRequest(
            "accounts from another server have no email here".into(),
        ));
    }
    let audio = fields
        .audio_language
        .as_deref()
        .map(auth::validate_language)
        .transpose()?;
    let subtitles = fields
        .subtitle_language
        .as_deref()
        .map(auth::validate_language)
        .transpose()?;
    let spoken = fields
        .spoken_language
        .as_deref()
        .map(auth::validate_locale)
        .transpose()?;
    let content = fields
        .content_language
        .as_deref()
        .map(auth::validate_locale)
        .transpose()?;
    sqlx::query(
        "UPDATE users SET
            email = CASE WHEN ?1 THEN ?2 ELSE email END,
            audio_language = CASE WHEN ?3 THEN ?4 ELSE audio_language END,
            subtitle_mode = coalesce(?5, subtitle_mode),
            subtitle_language = CASE WHEN ?6 THEN ?7 ELSE subtitle_language END,
            spoken_language = CASE WHEN ?8 THEN ?9 ELSE spoken_language END,
            content_language = CASE WHEN ?10 THEN ?11 ELSE content_language END
         WHERE id = ?12",
    )
    .bind(email.is_some())
    .bind(email.flatten())
    .bind(audio.is_some())
    .bind(audio.flatten())
    .bind(fields.subtitle_mode)
    .bind(subtitles.is_some())
    .bind(subtitles.flatten())
    .bind(spoken.is_some())
    .bind(spoken.flatten())
    .bind(content.is_some())
    .bind(content.flatten())
    .bind(user.id)
    .execute(conn)
    .await
    .map_err(|e| {
        if is_unique_violation(&e) {
            ApiError::Conflict("another account already uses this email".into())
        } else {
            e.into()
        }
    })?;
    Ok(())
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ChangePassword {
    pub current_password: String,
    pub new_password: String,
}

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct Device {
    pub id: i64,
    pub name: String,
    pub created_at: String,
    pub last_used_at: String,
    /// True for the session making this request.
    pub current: bool,
}

/// The signed-in user, and what the server says to them.
#[derive(Debug, Serialize, ToSchema)]
pub struct Me {
    #[serde(flatten)]
    pub user: User,
    /// The owner's message for when the server can't be reached: apps keep it to show then.
    pub unavailable_message: Option<String>,
}

/// The signed-in user.
#[utoipa::path(get, path = "/me", tag = "me", responses((status = 200, body = Me)))]
pub async fn get_me(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Me>, ApiError> {
    Ok(Json(Me {
        user: current.user,
        unavailable_message: crate::api::server_settings::unavailable_message(&state.db).await?,
    }))
}

/// Updates the signed-in user's name, profile details and UI preferences.
#[utoipa::path(
    patch,
    path = "/me",
    tag = "me",
    request_body = UpdateMe,
    responses(
        (status = 200, body = User),
        (status = 400, body = crate::error::Problem),
        (status = 409, description = "Email used by another account", body = crate::error::Problem),
    )
)]
pub async fn update_me(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<UpdateMe>,
) -> Result<Json<User>, ApiError> {
    let display_name = body
        .display_name
        .as_deref()
        .map(auth::validate_display_name)
        .transpose()?;
    let mut synced = body.profile.synced();
    for (name, set) in [
        ("advanced", body.advanced.is_some()),
        ("share_activity", body.share_activity.is_some()),
        (
            "keep_finished_in_later",
            body.keep_finished_in_later.is_some(),
        ),
    ] {
        if set {
            synced.push(name);
        }
    }
    let mut tx = crate::db::begin_write(&state.db).await?;
    apply_profile(&mut tx, &current.user, body.profile).await?;
    let user = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "UPDATE users SET display_name = coalesce(?, display_name), advanced = coalesce(?, advanced),
                          setup_dismissed = coalesce(?, setup_dismissed),
                          share_activity = coalesce(?, share_activity),
                          keep_finished_in_later = coalesce(?, keep_finished_in_later)
         WHERE id = ? RETURNING {USER_COLUMNS}"
    )))
    .bind(display_name)
    .bind(body.advanced)
    .bind(body.setup_dismissed)
    .bind(body.share_activity)
    .bind(body.keep_finished_in_later)
    .bind(current.user.id)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    if synced.contains(&"content_language") {
        state.metadata.request(); // fetches descriptions in the new language
    }
    if !synced.is_empty() {
        crate::sync::stamp_settings(&state, current.user.id, &synced).await?;
    }
    Ok(Json(user))
}

/// Changes the password and signs out every other device.
#[utoipa::path(
    put,
    path = "/me/password",
    tag = "me",
    request_body = ChangePassword,
    responses(
        (status = 204, description = "Password changed; other devices signed out"),
        (status = 400, body = crate::error::Problem),
        (status = 403, description = "Wrong current password", body = crate::error::Problem),
    )
)]
pub async fn change_password(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<ChangePassword>,
) -> Result<StatusCode, ApiError> {
    if current.user.kind == UserKind::Remote {
        return Err(remote_has_no_password());
    }
    let (hash,): (Option<String>,) = sqlx::query_as("SELECT password_hash FROM users WHERE id = ?")
        .bind(current.user.id)
        .fetch_one(&state.db)
        .await?;
    if !auth::verify_password(body.current_password, hash).await {
        return Err(ApiError::Forbidden);
    }
    auth::validate_password(&body.new_password)?;
    let hash = auth::hash_password(body.new_password).await?;

    let mut tx = crate::db::begin_write(&state.db).await?;
    sqlx::query("UPDATE users SET password_hash = ? WHERE id = ?")
        .bind(hash)
        .bind(current.user.id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM sessions WHERE user_id = ? AND id != ?")
        .bind(current.user.id)
        .bind(current.session_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct DeleteAccount {
    pub password: String,
}

/// Deletes the signed-in account, its profiles and all they hold (history, playlists, requests), and
/// signs them out everywhere. Not the owner's: the server is theirs.
#[utoipa::path(
    operation_id = "delete_me",
    delete,
    path = "/me",
    tag = "me",
    request_body = DeleteAccount,
    responses(
        (status = 204, description = "Account deleted"),
        (status = 400, description = "The owner's account", body = crate::error::Problem),
        (status = 403, description = "Wrong password, or not an account holder", body = crate::error::Problem),
    )
)]
pub async fn delete_me(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<DeleteAccount>,
) -> Result<StatusCode, ApiError> {
    crate::api::profiles::confirm_password(&state, &current, body.password).await?;
    if current.user.role == Role::Owner {
        return Err(ApiError::BadRequest(
            "the owner account cannot be deleted".into(),
        ));
    }
    sqlx::query("DELETE FROM users WHERE id = ?")
        .bind(current.user.id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The signed-in user's device sessions.
#[utoipa::path(get, path = "/me/devices", tag = "me", responses((status = 200, body = Vec<Device>)))]
pub async fn devices(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<Device>>, ApiError> {
    let devices = sqlx::query_as(
        "SELECT id, name, created_at, last_used_at, id = ? AS current
         FROM sessions WHERE user_id = ? AND kind = 'device' ORDER BY last_used_at DESC",
    )
    .bind(current.session_id)
    .bind(current.user.id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(devices))
}

/// Signs out one of the user's devices.
#[utoipa::path(
    delete,
    path = "/me/devices/{id}",
    tag = "me",
    params(("id" = i64, Path, description = "Device session id")),
    responses((status = 204, description = "Device signed out"), (status = 404, body = crate::error::Problem))
)]
pub async fn revoke_device(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    let result =
        sqlx::query("DELETE FROM sessions WHERE id = ? AND user_id = ? AND kind = 'device'")
            .bind(id)
            .bind(current.user.id)
            .execute(&state.db)
            .await?;
    if result.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

pub fn remote_has_no_password() -> ApiError {
    ApiError::BadRequest("this account belongs to another server and has no password here".into())
}

/// Signs out every other device of the signed-in account.
#[utoipa::path(
    operation_id = "revoke_other_devices",
    delete,
    path = "/me/devices",
    tag = "me",
    responses((status = 204, description = "Other devices signed out"))
)]
pub async fn revoke_other_devices(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<StatusCode, ApiError> {
    sqlx::query("DELETE FROM sessions WHERE user_id = ? AND id != ? AND kind = 'device'")
        .bind(current.user.id)
        .bind(current.session_id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
