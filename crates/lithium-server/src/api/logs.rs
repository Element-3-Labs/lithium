//! The Logs page: the server's recent log lines, from INFO up, and the days kept on disk (admins).

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::Deserialize;
use utoipa::IntoParams;

use crate::AppState;
use crate::auth::Admin;
use crate::error::{ApiError, ApiQuery};
use crate::logbuffer::LogLine;
use crate::logfiles::LogDay;

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct LogsQuery {
    /// Only the lines after this line id (0 or none: every line kept). Live lines only.
    #[serde(default)]
    pub after: u64,
    /// A day kept on disk, `YYYY-MM-DD` (the server's local date): that day's lines from its file.
    pub day: Option<String>,
}

/// The server's log lines, oldest first. Without `day`: the last 5,000 from INFO up, kept in memory
/// since it started; poll with `after` set to the last id seen to get only the new ones. With `day`:
/// that day's lines from the files kept 14 days (its last 100,000), numbered from 1 (admins).
#[utoipa::path(get, path = "/server/logs", operation_id = "server_logs", tag = "server", params(LogsQuery),
    responses((status = 200, body = Vec<LogLine>), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn list(
    State(state): State<AppState>,
    _: Admin,
    ApiQuery(query): ApiQuery<LogsQuery>,
) -> Result<Json<Vec<LogLine>>, ApiError> {
    let Some(day) = query.day else {
        return Ok(Json(crate::logbuffer::recent().after(query.after)));
    };
    let day = chrono::NaiveDate::parse_from_str(&day, "%Y-%m-%d").map_err(|_| {
        ApiError::Rejected(
            StatusCode::BAD_REQUEST,
            "The day must be YYYY-MM-DD.".into(),
        )
    })?;
    let dir = state.data_dir.join("logs");
    let lines = tokio::task::spawn_blocking(move || crate::logfiles::read(&dir, day))
        .await
        .map_err(anyhow::Error::from)?
        .map_err(anyhow::Error::from)?;
    Ok(Json(lines))
}

/// The days whose log lines are kept on disk (14 at most), newest first, with their sizes (admins).
#[utoipa::path(get, path = "/server/logs/days", operation_id = "server_log_days", tag = "server",
    responses((status = 200, body = Vec<LogDay>), (status = 403, body = crate::error::Problem)))]
pub async fn days(State(state): State<AppState>, _: Admin) -> Result<Json<Vec<LogDay>>, ApiError> {
    let dir = state.data_dir.join("logs");
    Ok(Json(
        tokio::task::spawn_blocking(move || crate::logfiles::days(&dir))
            .await
            .map_err(anyhow::Error::from)?,
    ))
}
