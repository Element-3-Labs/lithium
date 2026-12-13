//! Friends on other Lithium servers (see docs/architecture/federation.md).
//!
//! Host side: another server redeems an invite for one of its users over iroh, and gets a token for
//! a remote account here. Home side: a user's connections, the servers they were invited to.

use axum::body::Body;
use axum::extract::State;
use axum::http::{Request, StatusCode, header};
use axum::{Extension, Json};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::api::invites::by_code;
use crate::auth::{self, CurrentUser, NOW, Role, USER_COLUMNS, User};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::remote::{self, RemotePeer};

/// What a home server sends to redeem an invite for one of its users.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct JoinRequest {
    pub code: String,
    /// The person's global id on their home server.
    pub uid: String,
    pub display_name: String,
    /// The home server's name.
    pub home_name: String,
}

/// What the home server gets back: the token of the person's account here.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct Joined {
    pub token: String,
    pub server_name: String,
    pub server_key: String,
    pub public_name: Option<String>,
}

/// A server the user was invited to as a friend. Their apps talk to it directly with the token.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct Connection {
    pub id: i64,
    pub server_key: String,
    pub server_name: String,
    pub public_name: Option<String>,
    /// Access token on that server (only ever shown to its owner).
    pub token: String,
    /// `active` or `revoked`.
    pub status: String,
    /// Why the last check failed (the server was unreachable).
    pub error: Option<String>,
    pub created_at: String,
    pub checked_at: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct AddConnection {
    /// A friend link: `lithium://join/<server key or public name>/<code>`.
    pub link: String,
}

const CONNECTION_COLUMNS: &str =
    "id, server_key, server_name, public_name, token, status, error, created_at, checked_at";

pub(crate) async fn server_name(state: &AppState) -> Result<String, ApiError> {
    Ok(
        sqlx::query_scalar("SELECT name FROM server_identity WHERE id = 'self'")
            .fetch_one(&state.db)
            .await?,
    )
}

fn valid_uid(uid: &str) -> bool {
    (1..=64).contains(&uid.len()) && uid.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
}

/// Redeems a friend invite for a person of the calling server. Only over iroh: the caller's server
/// key comes from the connection's handshake.
#[utoipa::path(operation_id = "federation_join", post, path = "/federation/join", tag = "auth", security(()),
    request_body = JoinRequest,
    responses(
        (status = 200, body = Joined),
        (status = 400, body = crate::error::Problem),
        (status = 403, description = "Not over a server-to-server connection", body = crate::error::Problem),
        (status = 404, description = "Unknown, revoked or expired", body = crate::error::Problem),
        (status = 409, description = "Already used", body = crate::error::Problem),
        (status = 429, body = crate::error::Problem),
    ))]
pub async fn join(
    State(state): State<AppState>,
    peer: Option<Extension<RemotePeer>>,
    ApiJson(body): ApiJson<JoinRequest>,
) -> Result<Json<Joined>, ApiError> {
    let Some(Extension(RemotePeer(home_key))) = peer else {
        return Err(ApiError::Forbidden);
    };
    if home_key == state.identity.public_key {
        return Err(ApiError::BadRequest("a server can't invite itself".into()));
    }
    if !valid_uid(&body.uid) {
        return Err(ApiError::BadRequest("uid is not a valid id".into()));
    }
    let display_name = auth::validate_display_name(&body.display_name)?;
    let home_name = auth::validate_display_name(&body.home_name)?;
    let key = format!("friend:{}", auth::token_hash(&body.code));
    state.throttle.check(&key)?;
    let result = redeem(
        &state,
        &body.code,
        &home_key,
        &body.uid,
        &display_name,
        &home_name,
    )
    .await;
    match &result {
        Ok(_) => state.throttle.succeeded(&key),
        Err(_) => state.throttle.failed(&key),
    }
    let user = result?;
    tracing::info!(home = %home_key, user = %user.display_name, "friend invite redeemed");
    let token =
        auth::create_session(&state.db, user.id, &format!("{home_name} (Lithium server)")).await?;
    let public_name = crate::metadata::setting(&state.db, crate::public_name::SETTING_NAME).await?;
    Ok(Json(Joined {
        token,
        server_name: server_name(&state).await?,
        server_key: state.identity.public_key.clone(),
        public_name,
    }))
}

async fn redeem(
    state: &AppState,
    code: &str,
    home_key: &str,
    uid: &str,
    display_name: &str,
    home_name: &str,
) -> Result<User, ApiError> {
    let invite = by_code(state, code, "person").await?;
    if invite.role != Role::User {
        return Err(ApiError::BadRequest(
            "this invite gives management rights; it's only for people with an account here".into(),
        ));
    }
    let mut tx = crate::db::begin_write(&state.db).await?;
    let claimed = sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE invites SET used_at = {NOW} WHERE id = ? AND used_at IS NULL AND expires_at > {NOW}"
    )))
    .bind(invite.id)
    .execute(&mut *tx)
    .await?;
    if claimed.rows_affected() == 0 {
        return Err(ApiError::Conflict("this invite was already used".into()));
    }
    let user: User = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "INSERT INTO users (username, display_name, kind, role, home_key, home_uid, home_name, created_at)
         VALUES ('remote-' || ?3, ?1, 'remote', 'user', ?2, ?3, ?4, {NOW})
         ON CONFLICT (home_key, home_uid) WHERE kind = 'remote'
         DO UPDATE SET display_name = excluded.display_name, home_name = excluded.home_name
         RETURNING {USER_COLUMNS}"
    )))
    .bind(display_name)
    .bind(home_key)
    .bind(uid)
    .bind(home_name)
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query("UPDATE invites SET used_by = ? WHERE id = ?")
        .bind(user.id)
        .bind(invite.id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT OR IGNORE INTO library_access (library_id, user_id)
         SELECT library_id, ? FROM invite_libraries WHERE invite_id = ?",
    )
    .bind(user.id)
    .bind(invite.id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(user)
}

/// Splits `lithium://join/<server>/<code>`.
fn parse_link(link: &str) -> Result<(String, String), ApiError> {
    let bad = || ApiError::BadRequest("this isn't a friend link (lithium://join/…)".into());
    let rest = link
        .trim()
        .strip_prefix("lithium://join/")
        .ok_or_else(bad)?;
    let (server, code) = rest.split_once('/').ok_or_else(bad)?;
    let code = code.trim_end_matches('/');
    if server.is_empty() || !code.starts_with("inv_") || code.contains('/') {
        return Err(bad());
    }
    Ok((server.to_owned(), code.to_owned()))
}

/// The server key a link names: the key itself, or a public name resolved through DNS.
pub(crate) async fn server_key(state: &AppState, server: &str) -> Result<String, ApiError> {
    if remote::node_id(server).is_ok() {
        return Ok(server.to_owned());
    }
    let name = crate::public_name::validate_name(server)?;
    crate::public_name::resolve(state.dns.as_ref(), &name)
        .await
        .ok()
        .flatten()
        .ok_or_else(|| ApiError::BadRequest(format!("{name} doesn't point to a Lithium server")))
}

/// Sends a request to another server; returns its status and body.
async fn call(
    state: &AppState,
    key: &str,
    request: Request<Body>,
) -> Result<(StatusCode, axum::body::Bytes), ApiError> {
    let unreachable = |e: anyhow::Error| {
        ApiError::Rejected(
            StatusCode::BAD_GATEWAY,
            format!("couldn't reach that server: {e:#}"),
        )
    };
    let id = remote::node_id(key).map_err(|e| ApiError::BadRequest(e.to_string()))?;
    let response = state
        .remote
        .request(id, request)
        .await
        .map_err(unreachable)?;
    let status = response.status();
    // Answers here are small JSON documents.
    let body = axum::body::to_bytes(Body::new(response.into_body()), 1 << 20)
        .await
        .map_err(|e| unreachable(anyhow::anyhow!("{e}")))?;
    Ok((status, body))
}

fn problem(body: &[u8]) -> String {
    serde_json::from_slice::<serde_json::Value>(body)
        .ok()
        .and_then(|v| v["detail"].as_str().map(str::to_owned))
        .unwrap_or_default()
}

fn local(current: &CurrentUser) -> Result<(), ApiError> {
    if current.user.kind == auth::UserKind::Remote {
        return Err(ApiError::Forbidden);
    }
    Ok(())
}

async fn find(state: &AppState, current: &CurrentUser, id: i64) -> Result<Connection, ApiError> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {CONNECTION_COLUMNS} FROM connections WHERE id = ? AND user_id = ?"
    )))
    .bind(id)
    .bind(current.user.id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)
}

/// Servers you were invited to as a friend, with the token your apps use there.
#[utoipa::path(operation_id = "list_connections", get, path = "/connections", tag = "users",
    responses((status = 200, body = Vec<Connection>)))]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<Connection>>, ApiError> {
    Ok(Json(
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {CONNECTION_COLUMNS} FROM connections WHERE user_id = ? ORDER BY server_name COLLATE NOCASE"
        )))
        .bind(current.user.id)
        .fetch_all(&state.db)
        .await?,
    ))
}

/// Accepts a friend link: this server redeems it on the other server for you, over iroh.
#[utoipa::path(operation_id = "add_connection", post, path = "/connections", tag = "users", request_body = AddConnection,
    responses(
        (status = 201, body = Connection),
        (status = 400, description = "Not a friend link, or unknown or expired", body = crate::error::Problem),
        (status = 409, description = "Already used", body = crate::error::Problem),
        (status = 502, description = "That server can't be reached", body = crate::error::Problem),
    ))]
pub async fn add(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<AddConnection>,
) -> Result<(StatusCode, Json<Connection>), ApiError> {
    local(&current)?;
    let (server, code) = parse_link(&body.link)?;
    let key = server_key(&state, &server).await?;
    if key == state.identity.public_key {
        return Err(ApiError::BadRequest(
            "this link is for this server: open it in a browser instead".into(),
        ));
    }
    let request = JoinRequest {
        code,
        uid: current.user.uid.clone(),
        display_name: current.user.display_name.clone(),
        home_name: server_name(&state).await?,
    };
    let request = Request::post("/api/v1/federation/join")
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(
            serde_json::to_vec(&request).map_err(anyhow::Error::from)?,
        ))
        .map_err(anyhow::Error::from)?;
    let (status, bytes) = call(&state, &key, request).await?;
    let joined: Joined = match status {
        StatusCode::OK => serde_json::from_slice(&bytes).map_err(anyhow::Error::from)?,
        StatusCode::NOT_FOUND => {
            return Err(ApiError::BadRequest(
                "this invite is unknown or has expired".into(),
            ));
        }
        StatusCode::BAD_REQUEST => return Err(ApiError::BadRequest(problem(&bytes))),
        StatusCode::CONFLICT => {
            return Err(ApiError::Conflict("this invite was already used".into()));
        }
        StatusCode::TOO_MANY_REQUESTS => {
            return Err(ApiError::Rejected(
                StatusCode::TOO_MANY_REQUESTS,
                "too many tries; wait a few minutes".into(),
            ));
        }
        status => {
            return Err(ApiError::Rejected(
                StatusCode::BAD_GATEWAY,
                format!("the server refused: {} ({status})", problem(&bytes)),
            ));
        }
    };
    if joined.server_key != key {
        return Err(ApiError::Rejected(
            StatusCode::BAD_GATEWAY,
            "the server answered with another key".into(),
        ));
    }
    let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO connections (user_id, server_key, server_name, public_name, token, status, created_at, checked_at)
         VALUES (?, ?, ?, ?, ?, 'active', {NOW}, {NOW})
         ON CONFLICT (user_id, server_key) DO UPDATE SET server_name = excluded.server_name,
            public_name = excluded.public_name, token = excluded.token, status = 'active', error = NULL,
            checked_at = excluded.checked_at
         RETURNING id"
    )))
    .bind(current.user.id)
    .bind(&key)
    .bind(&joined.server_name)
    .bind(&joined.public_name)
    .bind(&joined.token)
    .fetch_one(&state.db)
    .await?;
    Ok((StatusCode::CREATED, Json(find(&state, &current, id).await?)))
}

/// Checks the token still works there: refused means revoked. Refreshes your name there.
#[utoipa::path(operation_id = "check_connection", post, path = "/connections/{id}/check", tag = "users",
    params(("id" = i64, Path, description = "Connection id")),
    responses((status = 200, body = Connection), (status = 404, body = crate::error::Problem)))]
pub async fn check(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Connection>, ApiError> {
    let connection = find(&state, &current, id).await?;
    let me = Request::get("/api/v1/me")
        .header(
            header::AUTHORIZATION,
            format!("Bearer {}", connection.token),
        )
        .body(Body::empty())
        .map_err(anyhow::Error::from)?;
    let (status, error) = match call(&state, &connection.server_key, me).await {
        Ok((StatusCode::OK, bytes)) => {
            let there: serde_json::Value = serde_json::from_slice(&bytes).unwrap_or_default();
            if there["display_name"].as_str() != Some(current.user.display_name.as_str()) {
                let rename = Request::patch("/api/v1/me")
                    .header(
                        header::AUTHORIZATION,
                        format!("Bearer {}", connection.token),
                    )
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        serde_json::json!({ "display_name": current.user.display_name })
                            .to_string(),
                    ))
                    .map_err(anyhow::Error::from)?;
                let _ = call(&state, &connection.server_key, rename).await;
            }
            ("active", None)
        }
        Ok((StatusCode::UNAUTHORIZED, _)) => ("revoked", None),
        Ok((status, bytes)) => (
            connection.status.as_str(),
            Some(format!("{status}: {}", problem(&bytes))),
        ),
        Err(ApiError::Rejected(_, message)) => (connection.status.as_str(), Some(message)),
        Err(e) => return Err(e),
    };
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE connections SET status = ?, error = ?, checked_at = {NOW} WHERE id = ?"
    )))
    .bind(status)
    .bind(error)
    .bind(id)
    .execute(&state.db)
    .await?;
    Ok(Json(find(&state, &current, id).await?))
}

/// Forgets a connection, signing out on that server first when it can be reached.
#[utoipa::path(operation_id = "remove_connection", delete, path = "/connections/{id}", tag = "users",
    params(("id" = i64, Path, description = "Connection id")),
    responses((status = 204, description = "Removed"), (status = 404, body = crate::error::Problem)))]
pub async fn remove(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    let connection = find(&state, &current, id).await?;
    if let Ok(logout) = Request::post("/api/v1/auth/logout")
        .header(
            header::AUTHORIZATION,
            format!("Bearer {}", connection.token),
        )
        .body(Body::empty())
    {
        let _ = call(&state, &connection.server_key, logout).await;
    }
    sqlx::query("DELETE FROM connections WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links() {
        let key = "9nw7aqqsg4emg7phw4dwmzx6tcnnqcdu1eqs3ajnxsysz4r69tyy";
        assert_eq!(
            parse_link(&format!("lithium://join/{key}/inv_abc")).unwrap(),
            (key.to_owned(), "inv_abc".to_owned())
        );
        assert_eq!(
            parse_link(" lithium://join/den.example.com/inv_abc/ ").unwrap(),
            ("den.example.com".to_owned(), "inv_abc".to_owned())
        );
        for bad in [
            "https://den/join/inv_abc",
            "lithium://join/den",
            "lithium://join//inv_a",
            "lithium://join/den/abc",
            "lithium://join/den/inv_a/x",
        ] {
            assert!(parse_link(bad).is_err(), "{bad}");
        }
        assert!(valid_uid("0f8e2c4a-1b2c-4d3e-8f90-123456789abc"));
        assert!(!valid_uid("'; drop"));
    }
}
