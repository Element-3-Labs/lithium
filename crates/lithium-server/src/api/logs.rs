//! The Logs page: the server's recent log lines, from INFO up (admins).

use axum::Json;
use serde::Deserialize;
use utoipa::IntoParams;

use crate::auth::Admin;
use crate::error::{ApiError, ApiQuery};
use crate::logbuffer::LogLine;

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct LogsQuery {
    /// Only the lines after this line id (0 or none: every line kept).
    #[serde(default)]
    pub after: u64,
}

/// The server's recent log lines, oldest first: the last 5,000 from INFO up, kept in memory since
/// it started (admins). Poll with `after` set to the last id seen to get only the new ones.
#[utoipa::path(get, path = "/server/logs", operation_id = "server_logs", tag = "server", params(LogsQuery),
    responses((status = 200, body = Vec<LogLine>), (status = 403, body = crate::error::Problem)))]
pub async fn list(
    _: Admin,
    ApiQuery(query): ApiQuery<LogsQuery>,
) -> Result<Json<Vec<LogLine>>, ApiError> {
    Ok(Json(crate::logbuffer::recent().after(query.after)))
}
