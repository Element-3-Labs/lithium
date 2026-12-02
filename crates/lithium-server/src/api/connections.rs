//! Connections to other media apps (Plex, Sonarr, Radarr, Lidarr), for admins: their address
//! and key (never sent back), a test, a sync now, and how the last sync went.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{CurrentUser, NOW};
use crate::connections::{self, AppKind, SyncResult};
use crate::error::{ApiError, ApiJson, ApiPath};

#[derive(Debug, Serialize, ToSchema)]
pub struct AppConnection {
    pub id: i64,
    pub kind: AppKind,
    pub name: String,
    pub url: String,
    /// Whether its key or token is saved (it's never sent back).
    pub secret_set: bool,
    /// What syncs and where: `library_id` and `search` for the *arr apps.
    #[schema(value_type = Object)]
    pub options: Value,
    pub last_sync_at: Option<String>,
    pub last_result: Option<SyncResult>,
    pub last_error: Option<String>,
    /// A sync is running now.
    pub syncing: bool,
}

#[derive(sqlx::FromRow)]
struct Row {
    id: i64,
    kind: AppKind,
    name: String,
    url: String,
    secret_set: bool,
    options: String,
    last_sync_at: Option<String>,
    last_result: Option<String>,
    last_error: Option<String>,
}

const COLUMNS: &str = "id, kind, name, url, secret IS NOT NULL AS secret_set, options, last_sync_at, last_result, last_error";

fn connection(state: &AppState, row: Row) -> AppConnection {
    AppConnection {
        syncing: state.connections.is_running(row.id),
        id: row.id,
        kind: row.kind,
        name: row.name,
        url: row.url,
        secret_set: row.secret_set,
        options: serde_json::from_str(&row.options).unwrap_or(Value::Null),
        last_sync_at: row.last_sync_at,
        last_result: row.last_result.and_then(|r| serde_json::from_str(&r).ok()),
        last_error: row.last_error,
    }
}

async fn found(state: &AppState, id: i64) -> Result<AppConnection, ApiError> {
    let row: Row = sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM app_connections WHERE id = ?"
    ))
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)?;
    Ok(connection(state, row))
}

/// An http(s) address without a trailing slash.
fn checked_url(url: &str) -> Result<String, ApiError> {
    let url = url.trim().trim_end_matches('/');
    match reqwest::Url::parse(url) {
        Ok(parsed) if matches!(parsed.scheme(), "http" | "https") && parsed.host().is_some() => {
            Ok(url.to_owned())
        }
        _ => Err(ApiError::BadRequest(
            "the address must start with http:// or https://".into(),
        )),
    }
}

fn seal(state: &AppState, secret: &str) -> Result<Option<String>, ApiError> {
    let secret = secret.trim();
    if secret.is_empty() {
        return Ok(None);
    }
    Ok(Some(
        state
            .shares
            .secrets
            .seal(secret)
            .map_err(anyhow::Error::from)?,
    ))
}

/// The connections, for admins.
#[utoipa::path(get, path = "/integrations", operation_id = "list_connections", tag = "connections",
    responses((status = 200, body = Vec<AppConnection>), (status = 403, body = crate::error::Problem)))]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<AppConnection>>, ApiError> {
    current.require_admin()?;
    let rows: Vec<Row> = sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM app_connections ORDER BY kind, name"
    ))
    .fetch_all(&state.db)
    .await?;
    Ok(Json(
        rows.into_iter().map(|r| connection(&state, r)).collect(),
    ))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct NewConnection {
    pub kind: AppKind,
    /// Shown on its card (default: the app's name).
    pub name: Option<String>,
    pub url: String,
    /// The API key (the *arr apps) or token (Plex).
    pub secret: Option<String>,
    #[schema(value_type = Option<Object>)]
    pub options: Option<Value>,
}

/// Adds a connection; it syncs within the hour, or now when asked.
#[utoipa::path(post, path = "/integrations", operation_id = "create_connection", tag = "connections",
    request_body = NewConnection,
    responses((status = 201, body = AppConnection), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn create(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<NewConnection>,
) -> Result<(StatusCode, Json<AppConnection>), ApiError> {
    current.require_admin()?;
    let url = checked_url(&body.url)?;
    let default_name = match body.kind {
        AppKind::Plex => "Plex",
        AppKind::Sonarr => "Sonarr",
        AppKind::Radarr => "Radarr",
        AppKind::Lidarr => "Lidarr",
    };
    let name = body
        .name
        .as_deref()
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .unwrap_or(default_name);
    let id: i64 = sqlx::query_scalar(&format!(
        "INSERT INTO app_connections (kind, name, url, secret, options, created_at) VALUES (?, ?, ?, ?, ?, {NOW}) RETURNING id"
    ))
    .bind(body.kind)
    .bind(name)
    .bind(url)
    .bind(seal(&state, body.secret.as_deref().unwrap_or(""))?)
    .bind(body.options.unwrap_or_else(|| serde_json::json!({})).to_string())
    .fetch_one(&state.db)
    .await?;
    Ok((StatusCode::CREATED, Json(found(&state, id).await?)))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateConnection {
    pub name: Option<String>,
    pub url: Option<String>,
    /// A new key; empty removes it; absent keeps it.
    pub secret: Option<String>,
    #[schema(value_type = Option<Object>)]
    pub options: Option<Value>,
}

/// Changes a connection.
#[utoipa::path(patch, path = "/integrations/{id}", operation_id = "update_connection", tag = "connections",
    params(("id" = i64, Path, description = "Connection id")),
    request_body = UpdateConnection,
    responses((status = 200, body = AppConnection), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn update(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<UpdateConnection>,
) -> Result<Json<AppConnection>, ApiError> {
    current.require_admin()?;
    found(&state, id).await?;
    if let Some(name) = body
        .name
        .as_deref()
        .map(str::trim)
        .filter(|n| !n.is_empty())
    {
        sqlx::query("UPDATE app_connections SET name = ? WHERE id = ?")
            .bind(name)
            .bind(id)
            .execute(&state.db)
            .await?;
    }
    if let Some(url) = &body.url {
        sqlx::query("UPDATE app_connections SET url = ? WHERE id = ?")
            .bind(checked_url(url)?)
            .bind(id)
            .execute(&state.db)
            .await?;
    }
    if let Some(secret) = &body.secret {
        sqlx::query("UPDATE app_connections SET secret = ? WHERE id = ?")
            .bind(seal(&state, secret)?)
            .bind(id)
            .execute(&state.db)
            .await?;
    }
    if let Some(options) = &body.options {
        sqlx::query("UPDATE app_connections SET options = ? WHERE id = ?")
            .bind(options.to_string())
            .bind(id)
            .execute(&state.db)
            .await?;
    }
    Ok(Json(found(&state, id).await?))
}

/// Removes a connection. What it brought stays.
#[utoipa::path(delete, path = "/integrations/{id}", operation_id = "delete_connection", tag = "connections",
    params(("id" = i64, Path, description = "Connection id")),
    responses((status = 204), (status = 404, body = crate::error::Problem)))]
pub async fn delete(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    current.require_admin()?;
    let gone = sqlx::query("DELETE FROM app_connections WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?
        .rows_affected();
    if gone == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ConnectionTest {
    /// The app's name and version, when it answered with the key.
    pub app: Option<String>,
    /// Why it didn't.
    pub error: Option<String>,
}

/// Checks the app answers with the saved key.
#[utoipa::path(post, path = "/integrations/{id}/test", operation_id = "test_connection", tag = "connections",
    params(("id" = i64, Path, description = "Connection id")),
    responses((status = 200, body = ConnectionTest), (status = 404, body = crate::error::Problem)))]
pub async fn test(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<ConnectionTest>, ApiError> {
    current.require_admin()?;
    let connection = connections::load(&state, id)
        .await?
        .ok_or(ApiError::NotFound)?;
    Ok(Json(match connections::check(&connection).await {
        Ok(app) => ConnectionTest {
            app: Some(app),
            error: None,
        },
        Err(e) => ConnectionTest {
            app: None,
            error: Some(format!("{e:#}")),
        },
    }))
}

/// Syncs a connection now (in the background); its card follows.
#[utoipa::path(post, path = "/integrations/{id}/sync", operation_id = "sync_connection", tag = "connections",
    params(("id" = i64, Path, description = "Connection id")),
    responses((status = 202, body = AppConnection), (status = 404, body = crate::error::Problem)))]
pub async fn sync(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<(StatusCode, Json<AppConnection>), ApiError> {
    current.require_admin()?;
    found(&state, id).await?;
    state.connections.request(&state, id);
    Ok((StatusCode::ACCEPTED, Json(found(&state, id).await?)))
}
