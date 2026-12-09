//! Signing in with a person's music app password (`subsonic_passwords`), never their account
//! password: the same one for Subsonic and Jellyfin apps.

use crate::AppState;
use crate::auth::{CurrentUser, NOW, USER_COLUMNS, User};
use crate::error::ApiError;

/// The local account `username` names when `matches` accepts its music app password; 401
/// otherwise (also without one). Failures are counted on their own key, so an app with an old
/// password doesn't lock the person's web sign-in.
pub(crate) async fn sign_in(
    state: &AppState,
    username: &str,
    matches: impl FnOnce(&str) -> bool,
) -> Result<CurrentUser, ApiError> {
    let key = format!("subsonic:{username}");
    state.throttle.check(&key)?;
    let row: Option<(i64, String)> = sqlx::query_as(
        "SELECT u.id, p.secret FROM users u JOIN subsonic_passwords p ON p.user_id = u.id
         WHERE u.username = ? AND u.kind = 'local'",
    )
    .bind(username)
    .fetch_optional(&state.db)
    .await?;
    let secret = row.as_ref().and_then(|(_, sealed)| {
        state
            .shares
            .secrets
            .open(sealed)
            .inspect_err(|_| tracing::warn!("a music app password can't be read anymore"))
            .ok()
    });
    let signed_in = secret.is_some_and(|secret| matches(&secret));
    let Some((id, _)) = row.filter(|_| signed_in) else {
        state.throttle.failed(&key);
        return Err(ApiError::Unauthorized);
    };
    state.throttle.succeeded(&key);
    used(state, id).await?;
    user(state, id).await
}

/// Notes the music app password was just used (at most once a minute).
pub(crate) async fn used(state: &AppState, user_id: i64) -> Result<(), ApiError> {
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE subsonic_passwords SET last_used_at = {NOW}
         WHERE user_id = ? AND (last_used_at IS NULL
           OR last_used_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 minutes'))"
    )))
    .bind(user_id)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// The person a music app acts as: no session, full scope.
pub(crate) async fn user(state: &AppState, id: i64) -> Result<CurrentUser, ApiError> {
    let user: User = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {USER_COLUMNS} FROM users WHERE users.id = ?"
    )))
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    Ok(CurrentUser {
        user,
        session_id: 0,
        scope: None,
    })
}
