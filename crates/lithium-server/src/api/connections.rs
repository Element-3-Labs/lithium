//! Connections to other media apps (Plex, Sonarr, Radarr, Lidarr), for admins: their address
//! and key (never sent back), a test, Plex's sync now and how it went, the *arr apps' import.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{CurrentUser, NOW};
use crate::connections::arr::{self, ImportChoice, ImportRow, Placement};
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
    /// Plex: the playlists it copies.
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
#[utoipa::path(get, path = "/integrations", operation_id = "list_integrations", tag = "connections",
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

/// Adds a connection; Plex syncs within the hour, or now when asked.
#[utoipa::path(post, path = "/integrations", operation_id = "create_integration", tag = "connections",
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
#[utoipa::path(patch, path = "/integrations/{id}", operation_id = "update_integration", tag = "connections",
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
#[utoipa::path(delete, path = "/integrations/{id}", operation_id = "delete_integration", tag = "connections",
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
#[utoipa::path(post, path = "/integrations/{id}/test", operation_id = "test_integration", tag = "connections",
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

/// Syncs a Plex connection now (in the background); its card follows. The *arr apps import instead.
#[utoipa::path(post, path = "/integrations/{id}/sync", operation_id = "sync_integration", tag = "connections",
    params(("id" = i64, Path, description = "Connection id")),
    responses((status = 202, body = AppConnection), (status = 404, body = crate::error::Problem)))]
pub async fn sync(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<(StatusCode, Json<AppConnection>), ApiError> {
    current.require_admin()?;
    if found(&state, id).await?.kind != AppKind::Plex {
        return Err(ApiError::BadRequest(
            "Sonarr, Radarr and Lidarr import instead".into(),
        ));
    }
    state.connections.request(&state, id);
    Ok((StatusCode::ACCEPTED, Json(found(&state, id).await?)))
}

async fn arr_connection(state: &AppState, id: i64) -> Result<connections::Connection, ApiError> {
    let connection = connections::load(state, id)
        .await?
        .ok_or(ApiError::NotFound)?;
    if connection.kind == AppKind::Plex {
        return Err(ApiError::BadRequest("Plex syncs: it doesn't import".into()));
    }
    Ok(connection)
}

/// An *arr app's monitored movies, shows or artists, and what importing each does (read from the app).
#[utoipa::path(get, path = "/integrations/{id}/import", operation_id = "integration_import_list", tag = "connections",
    params(("id" = i64, Path, description = "Connection id")),
    responses((status = 200, body = Vec<ImportRow>), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn import_list(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Vec<ImportRow>>, ApiError> {
    current.require_admin()?;
    let connection = arr_connection(&state, id).await?;
    Ok(Json(
        arr::import_list(&state, &connection)
            .await
            .map_err(|e| ApiError::BadRequest(format!("{e:#}")))?,
    ))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct PlacementRequest {
    /// The AI model to ask.
    pub model_id: i64,
}

/// Asks an AI model which library each title the import would add to the wanted list goes in,
/// from the libraries' names, genres and titles. Nothing is imported.
#[utoipa::path(post, path = "/integrations/{id}/import/placement", operation_id = "integration_import_placement", tag = "connections",
    params(("id" = i64, Path, description = "Connection id")),
    request_body = PlacementRequest,
    responses((status = 200, body = Vec<Placement>), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn import_placement(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<PlacementRequest>,
) -> Result<Json<Vec<Placement>>, ApiError> {
    current.require_admin()?;
    let connection = arr_connection(&state, id).await?;
    Ok(Json(arr::place(&state, &connection, body.model_id).await?))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ImportRequest {
    pub items: Vec<ImportChoice>,
    /// Search the titles right away (off: monitoring finds them on its rounds).
    #[serde(default)]
    pub search: bool,
}

/// Imports an *arr app's chosen titles once: monitored where a library has them, else wanted in
/// the library chosen for each.
#[utoipa::path(post, path = "/integrations/{id}/import", operation_id = "import_integration", tag = "connections",
    params(("id" = i64, Path, description = "Connection id")),
    request_body = ImportRequest,
    responses((status = 200, body = SyncResult), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn import(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<ImportRequest>,
) -> Result<Json<SyncResult>, ApiError> {
    current.require_admin()?;
    let connection = arr_connection(&state, id).await?;
    Ok(Json(
        arr::import(&state, &connection, &body.items, body.search).await?,
    ))
}

#[derive(Debug, Serialize, ToSchema)]
pub struct PlexSignIn {
    #[serde(flatten)]
    pub pin: crate::connections::plex::PlexPin,
    /// Send it back when asking how the sign-in went.
    pub client_id: String,
}

/// Starts signing in with Plex: open `url` (or enter `code` at plex.tv/link), then poll.
#[utoipa::path(post, path = "/integrations/plex/pin", operation_id = "plex_sign_in", tag = "connections",
    responses((status = 200, body = PlexSignIn), (status = 403, body = crate::error::Problem)))]
pub async fn plex_pin(current: CurrentUser) -> Result<Json<PlexSignIn>, ApiError> {
    current.require_admin()?;
    let client_id = format!("lithium-{}", crate::auth::random_secret(""));
    let pin = crate::connections::plex::start_pin("https://plex.tv", &client_id)
        .await
        .map_err(|e| ApiError::Rejected(StatusCode::BAD_GATEWAY, format!("{e:#}")))?;
    Ok(Json(PlexSignIn { pin, client_id }))
}

#[derive(Debug, Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct PinQuery {
    pub client_id: String,
}

/// How a Plex sign-in went: once approved, the Plex connection (made, or its token renewed) with
/// the account's own server; null while waiting.
#[utoipa::path(get, path = "/integrations/plex/pin/{id}", operation_id = "plex_sign_in_status", tag = "connections",
    params(("id" = i64, Path, description = "Sign-in id"), PinQuery),
    responses((status = 200, body = Option<AppConnection>), (status = 400, body = crate::error::Problem)))]
pub async fn plex_pin_status(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    crate::error::ApiQuery(query): crate::error::ApiQuery<PinQuery>,
) -> Result<Json<Option<AppConnection>>, ApiError> {
    current.require_admin()?;
    let plex = |e: anyhow::Error| ApiError::Rejected(StatusCode::BAD_GATEWAY, format!("{e:#}"));
    let Some(token) = crate::connections::plex::poll_pin("https://plex.tv", &query.client_id, id)
        .await
        .map_err(plex)?
    else {
        return Ok(Json(None));
    };
    let servers = crate::connections::plex::servers("https://plex.tv", &token, &query.client_id)
        .await
        .map_err(plex)?;
    let (server_id, name, url) = servers
        .into_iter()
        .next()
        .ok_or_else(|| ApiError::BadRequest("this Plex account has no server of its own".into()))?;
    let options = serde_json::json!({ "client_id": query.client_id, "server_id": server_id });
    let existing: Option<i64> =
        sqlx::query_scalar("SELECT id FROM app_connections WHERE kind = 'plex' LIMIT 1")
            .fetch_optional(&state.db)
            .await?;
    let id = match existing {
        Some(id) => {
            sqlx::query("UPDATE app_connections SET url = ?, secret = ?, options = json_patch(options, ?) WHERE id = ?")
                .bind(&url)
                .bind(seal(&state, &token)?)
                .bind(options.to_string())
                .bind(id)
                .execute(&state.db)
                .await?;
            id
        }
        None => sqlx::query_scalar(&format!(
            "INSERT INTO app_connections (kind, name, url, secret, options, created_at) VALUES ('plex', ?, ?, ?, ?, {NOW}) RETURNING id"
        ))
        .bind(name)
        .bind(&url)
        .bind(seal(&state, &token)?)
        // New: no playlist comes over until the person chooses.
        .bind(new_options(&options))
        .fetch_one(&state.db)
        .await?,
    };
    Ok(Json(Some(found(&state, id).await?)))
}

fn new_options(options: &Value) -> String {
    let mut options = options.clone();
    options["playlist_keys"] = serde_json::json!([]);
    options.to_string()
}

/// A Plex connection's playlists and collections to choose from (read from Plex).
#[utoipa::path(get, path = "/integrations/{id}/playlists", operation_id = "integration_playlists", tag = "connections",
    params(("id" = i64, Path, description = "Connection id")),
    responses((status = 200, body = Vec<crate::connections::plex::PlexPlaylist>), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn playlists(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Vec<crate::connections::plex::PlexPlaylist>>, ApiError> {
    current.require_admin()?;
    let connection = connections::load(&state, id)
        .await?
        .ok_or(ApiError::NotFound)?;
    if connection.kind != AppKind::Plex {
        return Err(ApiError::BadRequest(
            "only Plex has playlists to choose".into(),
        ));
    }
    Ok(Json(
        crate::connections::plex::playlist_choices(&state, &connection)
            .await
            .map_err(|e| ApiError::Rejected(StatusCode::BAD_GATEWAY, format!("{e:#}")))?,
    ))
}

#[derive(Debug, Serialize, Deserialize, ToSchema, sqlx::FromRow)]
pub struct ConnectionPerson {
    /// The person's id in the other app.
    pub external_id: String,
    pub external_name: String,
    /// The Lithium account their state goes to; null: not synced.
    pub user_id: Option<i64>,
}

/// A Plex connection's people and the Lithium accounts they map to (read from Plex again).
#[utoipa::path(get, path = "/integrations/{id}/people", operation_id = "integration_people", tag = "connections",
    params(("id" = i64, Path, description = "Connection id")),
    responses((status = 200, body = Vec<ConnectionPerson>), (status = 404, body = crate::error::Problem)))]
pub async fn people(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Vec<ConnectionPerson>>, ApiError> {
    current.require_admin()?;
    let connection = connections::load(&state, id)
        .await?
        .ok_or(ApiError::NotFound)?;
    if connection.kind == AppKind::Plex {
        crate::connections::plex::refresh_people(&state, &connection)
            .await
            .map_err(|e| ApiError::Rejected(StatusCode::BAD_GATEWAY, format!("{e:#}")))?;
    }
    Ok(Json(
        sqlx::query_as("SELECT external_id, external_name, user_id FROM app_connection_users WHERE connection_id = ? ORDER BY external_name")
            .bind(id)
            .fetch_all(&state.db)
            .await?,
    ))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct PersonMapping {
    pub external_id: String,
    /// A local Lithium account, or null to not sync this person.
    pub user_id: Option<i64>,
}

/// Maps a connection's person to a Lithium account (or to none).
#[utoipa::path(put, path = "/integrations/{id}/people", operation_id = "map_integration_person", tag = "connections",
    params(("id" = i64, Path, description = "Connection id")),
    request_body = PersonMapping,
    responses((status = 204), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn map_person(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<PersonMapping>,
) -> Result<StatusCode, ApiError> {
    current.require_admin()?;
    if let Some(user) = body.user_id {
        let local: bool =
            sqlx::query_scalar("SELECT count(*) > 0 FROM users WHERE id = ? AND kind = 'local'")
                .bind(user)
                .fetch_one(&state.db)
                .await?;
        if !local {
            return Err(ApiError::BadRequest(
                "map to an account of this server".into(),
            ));
        }
    }
    let changed = sqlx::query(
        "UPDATE app_connection_users SET user_id = ? WHERE connection_id = ? AND external_id = ?",
    )
    .bind(body.user_id)
    .bind(id)
    .bind(&body.external_id)
    .execute(&state.db)
    .await?
    .rows_affected();
    if changed == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}
