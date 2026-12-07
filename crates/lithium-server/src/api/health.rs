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
    /// The server's public key (z-base-32): its identity towards other servers.
    pub public_key: String,
    /// The household whose config this server keeps (its id only), for installs setting up nearby.
    pub household: Option<String>,
    /// Changes each time the server process starts: a page waiting for a restart compares it.
    pub boot: String,
}

/// This process's boot mark (a new process makes a new one).
static BOOT: std::sync::LazyLock<String> =
    std::sync::LazyLock::new(|| uuid::Uuid::new_v4().to_string());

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
    // The name can be changed at runtime, so it is read from the database.
    let name: Option<(String,)> =
        sqlx::query_as("SELECT name FROM server_identity WHERE id = 'self'")
            .fetch_one(&state.db)
            .await
            .ok();
    let (code, status) = if name.is_some() {
        (StatusCode::OK, HealthStatus::Ok)
    } else {
        (StatusCode::SERVICE_UNAVAILABLE, HealthStatus::Degraded)
    };
    let body = Health {
        status,
        version: VERSION,
        server_id: state.identity.server_id.clone(),
        server_name: name.map_or_else(|| state.identity.name.clone(), |(name,)| name),
        public_key: state.identity.public_key.clone(),
        household: crate::api::household::master_of(&state).await,
        boot: BOOT.clone(),
    };
    (code, Json(body))
}
