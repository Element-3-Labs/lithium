//! The Activity log page: who signed in, played, and changed what on the server (admins).

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::audit::Kind;
use crate::auth::Admin;
use crate::error::{ApiError, ApiQuery};

/// How many lines one page of the log holds.
const PAGE: i64 = 100;

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ActivityQuery {
    /// Only this kind of line.
    pub kind: Option<Kind>,
    /// Only this person's lines.
    pub user_id: Option<i64>,
    /// Only the lines before this time (the last `at` of the previous page).
    // shortcut: lines in the same second as a page's last one are skipped by the next page; a
    // (time, id) cursor would keep them, if pages ever split busy seconds.
    pub before: Option<String>,
}

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct ActivityEntry {
    /// RFC 3339, UTC.
    pub at: String,
    /// `None` once the account is deleted, or for a sign-in with an unknown name.
    pub user_id: Option<i64>,
    pub username: String,
    pub kind: Kind,
    /// What happened: "Changed the download settings", "Deleted user".
    pub text: String,
    /// What it was done to, when named: a user, a library, a title, the device signed in on.
    pub target: Option<String>,
    /// The title played (plays only), for its link.
    pub item_id: Option<i64>,
}

/// The last 90 days of the server's activity, newest first, 100 lines at a time (admins).
#[utoipa::path(get, path = "/server/activity-log", operation_id = "activity_log", tag = "server", params(ActivityQuery),
    responses((status = 200, body = Vec<ActivityEntry>), (status = 403, body = crate::error::Problem)))]
pub async fn list(
    State(state): State<AppState>,
    _: Admin,
    ApiQuery(query): ApiQuery<ActivityQuery>,
) -> Result<Json<Vec<ActivityEntry>>, ApiError> {
    let entries = sqlx::query_as(
        "SELECT * FROM (
             SELECT id, at, user_id, username, kind, text, target, NULL AS item_id FROM activity_log
             UNION ALL
             SELECT p.id, p.started_at, p.user_id, u.username, 'play', 'Played', i.title, p.item_id
             FROM plays p JOIN users u ON u.id = p.user_id JOIN items i ON i.id = p.item_id
         )
         WHERE at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-90 days')
           AND (?1 IS NULL OR kind = ?1) AND (?2 IS NULL OR user_id = ?2) AND (?3 IS NULL OR at < ?3)
         ORDER BY at DESC, id DESC LIMIT ?4",
    )
    .bind(query.kind)
    .bind(query.user_id)
    .bind(query.before)
    .bind(PAGE)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(entries))
}
