//! A person's own Plex, from their Watch history: they sign in with Plex, pick one of the servers
//! their account opens (their own or shared with them) and what comes over; it comes to their
//! account only, now and every hour, until they disconnect. Admins don't see it.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use utoipa::ToSchema;

use super::connections::{PinQuery, PlexSignIn};
use crate::AppState;
use crate::auth::{CurrentUser, NOW};
use crate::connections::plex::{self, PlexPlaylist, PlexServer};
use crate::connections::{self, SyncResult};
use crate::error::{ApiError, ApiJson, ApiPath};

/// plex.tv (tests point `LITHIUM_PLEX_TV` at a stand-in).
fn plex_tv() -> String {
    std::env::var("LITHIUM_PLEX_TV").unwrap_or_else(|_| "https://plex.tv".into())
}

fn plex_error(e: anyhow::Error) -> ApiError {
    ApiError::Rejected(StatusCode::BAD_GATEWAY, format!("{e:#}"))
}

#[derive(Debug, Serialize, ToSchema)]
pub struct MyPlex {
    /// The Plex account signed in.
    pub account: String,
    /// The server imported from, once chosen.
    pub server_id: Option<String>,
    pub server_name: Option<String>,
    pub watched: bool,
    pub history: bool,
    pub playlists: bool,
    pub ratings: bool,
    /// The playlists copied (none until chosen).
    pub playlist_keys: Vec<String>,
    pub last_sync_at: Option<String>,
    pub last_result: Option<SyncResult>,
    pub last_error: Option<String>,
    /// An import is running now.
    pub syncing: bool,
}

/// The person's connection id, if they have one.
async fn mine(state: &AppState, user: i64) -> Result<Option<i64>, ApiError> {
    Ok(
        sqlx::query_scalar("SELECT id FROM app_connections WHERE owner_user_id = ?")
            .bind(user)
            .fetch_optional(&state.db)
            .await?,
    )
}

async fn read(state: &AppState, user: i64) -> Result<Option<MyPlex>, ApiError> {
    #[allow(clippy::type_complexity)]
    let row: Option<(
        i64,
        String,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
    )> = sqlx::query_as(
        "SELECT c.id, c.name, c.options, c.last_sync_at, c.last_result, c.last_error,
                (SELECT external_name FROM app_connection_users WHERE connection_id = c.id LIMIT 1)
         FROM app_connections c WHERE c.owner_user_id = ?",
    )
    .bind(user)
    .fetch_optional(&state.db)
    .await?;
    let Some((id, name, options, last_sync_at, last_result, last_error, account)) = row else {
        return Ok(None);
    };
    let options: Value = serde_json::from_str(&options).unwrap_or(Value::Null);
    let on = |key: &str| options[key].as_bool().unwrap_or(true);
    let server_id = options["server_id"].as_str().map(str::to_owned);
    Ok(Some(MyPlex {
        account: account.unwrap_or_else(|| "Plex".into()),
        server_name: server_id.as_ref().map(|_| name),
        server_id,
        watched: on("watched"),
        history: on("history"),
        playlists: on("playlists"),
        ratings: on("ratings"),
        playlist_keys: options["playlist_keys"]
            .as_array()
            .map(|keys| {
                keys.iter()
                    .filter_map(|k| k.as_str().map(str::to_owned))
                    .collect()
            })
            .unwrap_or_default(),
        last_sync_at,
        last_result: last_result.and_then(|r| serde_json::from_str(&r).ok()),
        last_error,
        syncing: state.connections.is_running(id),
    }))
}

/// The person's Plex import, or null when they haven't connected Plex.
#[utoipa::path(get, path = "/me/plex", operation_id = "my_plex", tag = "me",
    responses((status = 200, body = Option<MyPlex>)))]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Option<MyPlex>>, ApiError> {
    Ok(Json(read(&state, current.user.id).await?))
}

/// Starts signing in with Plex: open `url` (or enter `code` at plex.tv/link), then poll.
#[utoipa::path(post, path = "/me/plex/pin", operation_id = "my_plex_sign_in", tag = "me",
    responses((status = 200, body = PlexSignIn)))]
pub async fn pin(_: CurrentUser) -> Result<Json<PlexSignIn>, ApiError> {
    let client_id = format!("lithium-{}", crate::auth::random_secret(""));
    let pin = plex::start_pin(&plex_tv(), &client_id)
        .await
        .map_err(plex_error)?;
    Ok(Json(PlexSignIn { pin, client_id }))
}

/// How the sign-in went: once approved, the person's Plex import (made, or signed in again); null
/// while waiting.
#[utoipa::path(get, path = "/me/plex/pin/{id}", operation_id = "my_plex_sign_in_status", tag = "me",
    params(("id" = i64, Path, description = "Sign-in id"), PinQuery),
    responses((status = 200, body = Option<MyPlex>), (status = 502, body = crate::error::Problem)))]
pub async fn pin_status(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    crate::error::ApiQuery(query): crate::error::ApiQuery<PinQuery>,
) -> Result<Json<Option<MyPlex>>, ApiError> {
    let tv = plex_tv();
    let Some(token) = plex::poll_pin(&tv, &query.client_id, id)
        .await
        .map_err(plex_error)?
    else {
        return Ok(Json(None));
    };
    let (uuid, name) = plex::account(&tv, &token, &query.client_id)
        .await
        .map_err(plex_error)?;
    let sealed = state
        .shares
        .secrets
        .seal(&token)
        .map_err(anyhow::Error::from)?;
    let user = current.user.id;
    let mut options = json!({ "client_id": query.client_id });
    if tv != "https://plex.tv" {
        options["plex_tv"] = json!(tv);
    }
    let id = match mine(&state, user).await? {
        // Signed in again (another account, or a renewed token): the server is chosen again.
        Some(id) => {
            sqlx::query("UPDATE app_connections SET secret = ?, options = json_remove(json_patch(options, ?), '$.server_id') WHERE id = ?")
                .bind(&sealed)
                .bind(options.to_string())
                .bind(id)
                .execute(&state.db)
                .await?;
            id
        }
        None => {
            // No playlist comes over until the person chooses.
            options["playlist_keys"] = json!([]);
            sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "INSERT INTO app_connections (kind, name, url, secret, options, owner_user_id, created_at)
                 VALUES ('plex', 'Plex', '', ?, ?, ?, {NOW}) RETURNING id"
            )))
            .bind(&sealed)
            .bind(options.to_string())
            .bind(user)
            .fetch_one(&state.db)
            .await?
        }
    };
    // The one person this connection brings: the account signed in, to this person only.
    sqlx::query("DELETE FROM app_connection_users WHERE connection_id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    sqlx::query("INSERT INTO app_connection_users (connection_id, external_id, external_name, user_id) VALUES (?, ?, ?, ?)")
        .bind(id)
        .bind(&uuid)
        .bind(&name)
        .bind(user)
        .execute(&state.db)
        .await?;
    Ok(Json(read(&state, user).await?))
}

async fn connection(state: &AppState, user: i64) -> Result<connections::Connection, ApiError> {
    let id = mine(state, user).await?.ok_or(ApiError::NotFound)?;
    connections::load(state, id)
        .await?
        .ok_or(ApiError::NotFound)
}

fn client_id(connection: &connections::Connection) -> String {
    connection.options["client_id"]
        .as_str()
        .unwrap_or("lithium")
        .to_owned()
}

/// The Plex servers the person's account opens: their own first, then those shared with them.
#[utoipa::path(get, path = "/me/plex/servers", operation_id = "my_plex_servers", tag = "me",
    responses((status = 200, body = Vec<PlexServer>), (status = 404, body = crate::error::Problem), (status = 502, body = crate::error::Problem)))]
pub async fn servers(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<PlexServer>>, ApiError> {
    let connection = connection(&state, current.user.id).await?;
    Ok(Json(
        plex::every_server(&plex_tv(), &connection.secret, &client_id(&connection))
            .await
            .map_err(plex_error)?,
    ))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct MyPlexChange {
    /// One of `GET /me/plex/servers`.
    pub server_id: Option<String>,
    pub watched: Option<bool>,
    pub history: Option<bool>,
    pub playlists: Option<bool>,
    pub ratings: Option<bool>,
    pub playlist_keys: Option<Vec<String>>,
}

/// Chooses the server, and what comes over.
#[utoipa::path(patch, path = "/me/plex", operation_id = "update_my_plex", tag = "me",
    request_body = MyPlexChange,
    responses((status = 200, body = MyPlex), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn update(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<MyPlexChange>,
) -> Result<Json<MyPlex>, ApiError> {
    let user = current.user.id;
    let connection = connection(&state, user).await?;
    let mut patch = json!({});
    for (key, value) in [
        ("watched", body.watched),
        ("history", body.history),
        ("playlists", body.playlists),
        ("ratings", body.ratings),
    ] {
        if let Some(on) = value {
            patch[key] = json!(on);
        }
    }
    if let Some(keys) = &body.playlist_keys {
        if keys.len() > 1000 || keys.iter().any(|k| k.len() > 100) {
            return Err(ApiError::BadRequest("too many playlists".into()));
        }
        patch["playlist_keys"] = json!(keys);
    }
    if let Some(server) = &body.server_id {
        let found = plex::every_server(&plex_tv(), &connection.secret, &client_id(&connection))
            .await
            .map_err(plex_error)?
            .into_iter()
            .find(|s| &s.id == server)
            .ok_or_else(|| {
                ApiError::BadRequest("your Plex account doesn't open that server".into())
            })?;
        if connection.options["server_id"].as_str() != Some(server) {
            // Another server: its own items and plays, read from the start; no playlist until chosen.
            sqlx::query("DELETE FROM app_sync_marks WHERE connection_id = ?")
                .bind(connection.id)
                .execute(&state.db)
                .await?;
            if body.playlist_keys.is_none() {
                patch["playlist_keys"] = json!([]);
            }
        }
        patch["server_id"] = json!(found.id);
        sqlx::query("UPDATE app_connections SET name = ? WHERE id = ?")
            .bind(&found.name)
            .bind(connection.id)
            .execute(&state.db)
            .await?;
    }
    // json_patch replaces arrays whole, as playlist_keys needs.
    sqlx::query("UPDATE app_connections SET options = json_patch(options, ?) WHERE id = ?")
        .bind(patch.to_string())
        .bind(connection.id)
        .execute(&state.db)
        .await?;
    read(&state, user)
        .await?
        .ok_or(ApiError::NotFound)
        .map(Json)
}

/// The person's Plex playlists to choose from (read from Plex).
#[utoipa::path(get, path = "/me/plex/playlists", operation_id = "my_plex_playlists", tag = "me",
    responses((status = 200, body = Vec<PlexPlaylist>), (status = 404, body = crate::error::Problem), (status = 502, body = crate::error::Problem)))]
pub async fn playlists(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<PlexPlaylist>>, ApiError> {
    let connection = connection(&state, current.user.id).await?;
    Ok(Json(
        plex::playlist_choices(&state, &connection)
            .await
            .map_err(plex_error)?,
    ))
}

/// Imports now (in the background); the import follows (`syncing`, then `last_result` or `last_error`).
#[utoipa::path(post, path = "/me/plex/sync", operation_id = "sync_my_plex", tag = "me",
    responses((status = 202, body = MyPlex), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn sync(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<(StatusCode, Json<MyPlex>), ApiError> {
    let user = current.user.id;
    let connection = connection(&state, user).await?;
    if connection.options["server_id"].is_null() {
        return Err(ApiError::BadRequest("choose your Plex server first".into()));
    }
    state.connections.request(&state, connection.id);
    let now = read(&state, user).await?.ok_or(ApiError::NotFound)?;
    Ok((StatusCode::ACCEPTED, Json(now)))
}

/// Disconnects Plex: nothing more comes over. What came stays.
#[utoipa::path(delete, path = "/me/plex", operation_id = "disconnect_my_plex", tag = "me",
    responses((status = 204), (status = 404, body = crate::error::Problem)))]
pub async fn delete(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<StatusCode, ApiError> {
    let gone = sqlx::query("DELETE FROM app_connections WHERE owner_user_id = ?")
        .bind(current.user.id)
        .execute(&state.db)
        .await?
        .rows_affected();
    if gone == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}
