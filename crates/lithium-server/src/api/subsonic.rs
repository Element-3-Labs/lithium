//! The signed-in person's music app password, for music apps that speak the Subsonic API (see
//! `crate::subsonic`) or Jellyfin's (`crate::jellyfin`): made (shown once), its state, turned off.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::Serialize;
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{CurrentUser, NOW, UserKind};
use crate::error::ApiError;

/// Characters of app passwords: lowercase letters and digits, without look-alikes (0 o 1 l i).
const ALPHABET: &[u8] = b"abcdefghjkmnpqrstuvwxyz23456789";
const LENGTH: usize = 24;

#[derive(Debug, Serialize, ToSchema)]
pub struct SubsonicAccess {
    /// Whether an app password is on.
    pub enabled: bool,
    /// The username music apps sign in with.
    pub username: String,
    /// When the app password was made (ISO 8601, UTC).
    pub created_at: Option<String>,
    /// When a music app last used it; null: never.
    pub last_used_at: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct NewSubsonicPassword {
    #[serde(flatten)]
    pub access: SubsonicAccess,
    /// The app password itself: shown this once only.
    pub password: String,
}

/// A new random app password: 24 readable characters (about 119 bits).
fn new_password() -> String {
    rand::random::<[u32; LENGTH]>()
        .iter()
        .map(|n| ALPHABET[*n as usize % ALPHABET.len()] as char)
        .collect()
}

async fn access(state: &AppState, current: &CurrentUser) -> Result<SubsonicAccess, ApiError> {
    let row: Option<(String, Option<String>)> =
        sqlx::query_as("SELECT created_at, last_used_at FROM subsonic_passwords WHERE user_id = ?")
            .bind(current.user.id)
            .fetch_optional(&state.db)
            .await?;
    Ok(SubsonicAccess {
        enabled: row.is_some(),
        username: current.user.username.clone(),
        created_at: row.as_ref().map(|(created, _)| created.clone()),
        last_used_at: row.and_then(|(_, used)| used),
    })
}

/// Jellyfin apps signed in with the old password are signed out.
async fn revoke_jellyfin(state: &AppState, user_id: i64) -> Result<(), ApiError> {
    sqlx::query("DELETE FROM jellyfin_tokens WHERE user_id = ?")
        .bind(user_id)
        .execute(&state.db)
        .await?;
    Ok(())
}

/// App passwords are managed from a signed-in app, never with an API token.
fn from_device(current: &CurrentUser) -> Result<(), ApiError> {
    match current.scope {
        None => Ok(()),
        Some(_) => Err(ApiError::Rejected(
            StatusCode::FORBIDDEN,
            "app passwords are managed from a signed-in app, not with a token".into(),
        )),
    }
}

/// Whether the signed-in person has an app password for music apps, and when it was last used.
#[utoipa::path(operation_id = "get_subsonic_access", get, path = "/me/subsonic", tag = "me",
    responses((status = 200, body = SubsonicAccess)))]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<SubsonicAccess>, ApiError> {
    Ok(Json(access(&state, &current).await?))
}

/// Makes a new app password, replacing the one before; the response carries it once.
#[utoipa::path(operation_id = "create_subsonic_password", post, path = "/me/subsonic", tag = "me",
    responses((status = 201, body = NewSubsonicPassword), (status = 403, body = crate::error::Problem)))]
pub async fn create(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<(StatusCode, Json<NewSubsonicPassword>), ApiError> {
    from_device(&current)?;
    if current.user.kind == UserKind::Remote {
        return Err(ApiError::Rejected(
            StatusCode::FORBIDDEN,
            "music apps sign in to your own server, not a friend's".into(),
        ));
    }
    let password = new_password();
    let sealed = state
        .shares
        .secrets
        .seal(&password)
        .map_err(anyhow::Error::from)?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO subsonic_passwords (user_id, secret, created_at) VALUES (?, ?, {NOW})
         ON CONFLICT (user_id) DO UPDATE SET secret = excluded.secret,
            created_at = excluded.created_at, last_used_at = NULL"
    )))
    .bind(current.user.id)
    .bind(sealed)
    .execute(&state.db)
    .await?;
    revoke_jellyfin(&state, current.user.id).await?;
    Ok((
        StatusCode::CREATED,
        Json(NewSubsonicPassword {
            access: access(&state, &current).await?,
            password,
        }),
    ))
}

/// Turns the app password off: music apps can't sign in until a new one is made.
#[utoipa::path(operation_id = "delete_subsonic_password", delete, path = "/me/subsonic", tag = "me",
    responses((status = 204), (status = 403, body = crate::error::Problem)))]
pub async fn delete(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<StatusCode, ApiError> {
    from_device(&current)?;
    sqlx::query("DELETE FROM subsonic_passwords WHERE user_id = ?")
        .bind(current.user.id)
        .execute(&state.db)
        .await?;
    revoke_jellyfin(&state, current.user.id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn passwords_are_long_readable_and_random() {
        let a = new_password();
        assert_eq!(a.len(), LENGTH);
        assert!(a.bytes().all(|b| ALPHABET.contains(&b)), "{a}");
        assert_ne!(a, new_password());
    }
}
