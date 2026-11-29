use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::Serialize;
use utoipa::ToSchema;

use crate::{AppState, VERSION};

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum HealthStatus {
    Ok,
    Degraded,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Health {
    pub status: HealthStatus,
    /// Server version.
    pub version: &'static str,
    /// Stable server ID (UUID).
    pub server_id: String,
    /// Display name of the server.
    pub server_name: String,
}

/// Server health and identity.
#[utoipa::path(
    get,
    path = "/health",
    tag = "system",
    security(()),
    responses(
        (status = 200, description = "Server is healthy", body = Health),
        (status = 503, description = "Database unreachable", body = Health),
    )
)]
pub async fn health(State(state): State<AppState>) -> (StatusCode, Json<Health>) {
    let db_ok = sqlx::query("SELECT 1").execute(&state.db).await.is_ok();
    let (code, status) = if db_ok {
        (StatusCode::OK, HealthStatus::Ok)
    } else {
        (StatusCode::SERVICE_UNAVAILABLE, HealthStatus::Degraded)
    };
    let body = Health {
        status,
        version: VERSION,
        server_id: state.identity.server_id.clone(),
        server_name: state.identity.name.clone(),
    };
    (code, Json(body))
}
