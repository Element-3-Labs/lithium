//! Agents sign in through the browser: OAuth 2.1 for the MCP endpoint, as MCP clients (Claude
//! Code, Codex, Cursor, VS Code, claude.ai) expect it. A client finds the server's metadata
//! (RFC 9728, RFC 8414), registers itself (RFC 7591), and sends the person's browser to
//! `/oauth/authorize`. The person signs in to the web UI, chooses who the agent acts as, its level
//! and its expiry on `/connect-agent`, and the client exchanges the one-time code it gets back
//! (PKCE S256 only) for an API token: a `sessions` row like those made on Agents & API.
//!
//! shortcut: access tokens are long-lived API tokens and there are no refresh tokens; an expired
//! connection signs in again. Rotation would need short access tokens and refresh tokens.

use axum::extract::{Form, Query, Request, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Redirect, Response};
use axum::{Json, Router, routing::get, routing::post};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{self, CurrentUser, NOW, Role, Scope, random_secret, token_hash};
use crate::error::{ApiError, ApiJson, ApiPath};

/// How long a sign-in may wait for the person, and a code for its client.
const REQUEST_MINUTES: i64 = 10;
const CODE_SECONDS: i64 = 60;

/// The address the client used: its `Host` (or a proxy's `X-Forwarded-Host`) and protocol.
/// It only names this server back to the client that asked, so a forged one misleads only itself.
pub fn base(headers: &HeaderMap) -> String {
    let first = |name: &str| {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.split(',').next())
            .map(str::trim)
            .filter(|v| !v.is_empty())
    };
    let host = first("x-forwarded-host")
        .or_else(|| first(header::HOST.as_str()))
        .filter(|h| {
            h.chars()
                .all(|c| c.is_ascii_alphanumeric() || "-.:[]".contains(c))
        })
        .unwrap_or("localhost");
    let proto = match first("x-forwarded-proto") {
        Some("https") => "https",
        _ => "http",
    };
    format!("{proto}://{host}")
}

/// The routes clients call without a token.
pub fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/.well-known/oauth-protected-resource",
            get(protected_resource),
        )
        .route(
            "/.well-known/oauth-protected-resource/mcp",
            get(protected_resource),
        )
        .route(
            "/.well-known/oauth-authorization-server",
            get(authorization_server),
        )
        .route("/oauth/register", post(register))
        .route("/oauth/authorize", get(authorize))
        .route("/oauth/token", post(token))
}

/// Tells a client without a valid token where to sign in (`/mcp` only).
pub async fn challenge(request: Request, next: Next) -> Response {
    let base = base(request.headers());
    let mut response = next.run(request).await;
    if response.status() == StatusCode::UNAUTHORIZED
        && let Ok(value) = HeaderValue::from_str(&format!(
            "Bearer resource_metadata=\"{base}/.well-known/oauth-protected-resource/mcp\""
        ))
    {
        response
            .headers_mut()
            .insert(header::WWW_AUTHENTICATE, value);
    }
    response
}

async fn protected_resource(headers: HeaderMap) -> Json<Value> {
    let base = base(&headers);
    Json(json!({
        "resource": format!("{base}/mcp"),
        "authorization_servers": [base],
        "bearer_methods_supported": ["header"],
        "resource_name": "Lithium",
    }))
}

async fn authorization_server(headers: HeaderMap) -> Json<Value> {
    let base = base(&headers);
    Json(json!({
        "issuer": base,
        "authorization_endpoint": format!("{base}/oauth/authorize"),
        "token_endpoint": format!("{base}/oauth/token"),
        "registration_endpoint": format!("{base}/oauth/register"),
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code"],
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
    }))
}

/// An OAuth error answer (`{error, error_description}`).
fn oauth_error(status: StatusCode, error: &str, description: &str) -> Response {
    (
        status,
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({ "error": error, "error_description": description })),
    )
        .into_response()
}

/// Where a client may send the person back: `https`, `http` on this machine (any port, RFC 8252),
/// or an app's own scheme (`cursor://`, `vscode://`…). Never script or file schemes.
fn redirect_allowed(uri: &str) -> bool {
    let Ok(url) = Url::parse(uri) else {
        return false;
    };
    if url.fragment().is_some() {
        return false;
    }
    match url.scheme() {
        "https" => url.host_str().is_some(),
        "http" => matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")),
        "javascript" | "data" | "file" | "about" | "blob" | "vbscript" | "ws" | "wss" | "ftp" => {
            false
        }
        _ => true,
    }
}

/// Whether `asked` is one of the `registered` redirects; on this machine, the port may differ.
fn redirect_matches(registered: &[String], asked: &str) -> bool {
    registered.iter().any(|r| {
        r == asked
            || matches!((Url::parse(r), Url::parse(asked)), (Ok(r), Ok(a))
                if r.scheme() == "http" && a.scheme() == "http"
                    && matches!(r.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
                    && r.host_str() == a.host_str() && r.path() == a.path() && r.query() == a.query())
    })
}

#[derive(Deserialize)]
struct Registration {
    #[serde(default)]
    redirect_uris: Vec<String>,
    client_name: Option<String>,
}

/// Dynamic client registration (RFC 7591): public clients only, with PKCE.
async fn register(State(state): State<AppState>, body: axum::body::Bytes) -> Response {
    let Ok(registration) = serde_json::from_slice::<Registration>(&body) else {
        return oauth_error(
            StatusCode::BAD_REQUEST,
            "invalid_client_metadata",
            "a JSON object with redirect_uris",
        );
    };
    let uris = registration.redirect_uris;
    if uris.is_empty() || uris.len() > 10 || uris.iter().any(|u| u.len() > 2000) {
        return oauth_error(
            StatusCode::BAD_REQUEST,
            "invalid_redirect_uri",
            "1 to 10 redirect_uris",
        );
    }
    if let Some(bad) = uris.iter().find(|u| !redirect_allowed(u)) {
        return oauth_error(
            StatusCode::BAD_REQUEST,
            "invalid_redirect_uri",
            &format!("{bad}: use https, http on localhost, or an app's own scheme"),
        );
    }
    let name: String = registration
        .client_name
        .as_deref()
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .unwrap_or("An agent")
        .chars()
        .take(100)
        .collect();
    let id = random_secret("lco_");
    let saved = async {
        // Clients that never got a token are dropped after a day: registration needs no sign-in.
        sqlx::query(
            "DELETE FROM oauth_clients WHERE used_at IS NULL
             AND created_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 day')",
        )
        .execute(&state.db)
        .await?;
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT INTO oauth_clients (id, name, redirect_uris, created_at) VALUES (?, ?, ?, {NOW})"
        )))
        .bind(&id)
        .bind(&name)
        .bind(json!(uris).to_string())
        .execute(&state.db)
        .await
    }
    .await;
    if let Err(e) = saved {
        tracing::warn!(error = %e, "cannot register an OAuth client");
        return oauth_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "server_error",
            "cannot save the client",
        );
    }
    (
        StatusCode::CREATED,
        Json(json!({
            "client_id": id,
            "client_id_issued_at": chrono::Utc::now().timestamp(),
            "client_name": name,
            "redirect_uris": uris,
            "token_endpoint_auth_method": "none",
            "grant_types": ["authorization_code"],
            "response_types": ["code"],
        })),
    )
        .into_response()
}

async fn client(state: &AppState, id: &str) -> Option<(String, Vec<String>)> {
    let (name, uris): (String, String) =
        sqlx::query_as("SELECT name, redirect_uris FROM oauth_clients WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten()?;
    Some((name, serde_json::from_str(&uris).unwrap_or_default()))
}

/// `uri` with these query parameters added.
fn with_query(uri: &str, pairs: &[(&str, &str)]) -> String {
    let mut url = Url::parse(uri).expect("redirects are checked when registered");
    {
        let mut query = url.query_pairs_mut();
        for (key, value) in pairs {
            query.append_pair(key, value);
        }
    }
    url.to_string()
}

#[derive(Deserialize)]
struct Authorize {
    response_type: Option<String>,
    client_id: Option<String>,
    redirect_uri: Option<String>,
    code_challenge: Option<String>,
    code_challenge_method: Option<String>,
    state: Option<String>,
    // `scope` and `resource` are accepted and not needed: the person chooses the level, and the
    // token only works on this server.
}

/// Starts a sign-in: checks the client and its redirect, then opens the web UI's consent page.
async fn authorize(State(state): State<AppState>, Query(query): Query<Authorize>) -> Response {
    // Before the redirect is known to be the client's, problems are told here, never sent on.
    let refuse = |what: &str| (StatusCode::BAD_REQUEST, what.to_owned()).into_response();
    let Some(client_id) = query.client_id.as_deref() else {
        return refuse("client_id is missing");
    };
    let Some((_, uris)) = client(&state, client_id).await else {
        return refuse("unknown client_id: the agent must register again");
    };
    let redirect = match query.redirect_uri.as_deref() {
        Some(asked) if redirect_matches(&uris, asked) => asked.to_owned(),
        None if uris.len() == 1 => uris[0].clone(),
        _ => return refuse("redirect_uri isn't one this client registered"),
    };
    let st = query.state.as_deref();
    let back = |error: &str, description: &str| {
        let mut pairs = vec![("error", error), ("error_description", description)];
        if let Some(st) = st {
            pairs.push(("state", st));
        }
        Redirect::to(&with_query(&redirect, &pairs)).into_response()
    };
    if query.response_type.as_deref() != Some("code") {
        return back("unsupported_response_type", "only response_type=code");
    }
    let challenge = match (
        query.code_challenge.as_deref(),
        query.code_challenge_method.as_deref(),
    ) {
        (Some(c), Some("S256")) if (43..=128).contains(&c.len()) => c,
        _ => {
            return back(
                "invalid_request",
                "PKCE with code_challenge_method=S256 is required",
            );
        }
    };
    let id = random_secret("");
    let saved = async {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "DELETE FROM oauth_requests
             WHERE created_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-{REQUEST_MINUTES} minutes')"
        )))
        .execute(&state.db)
        .await?;
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT INTO oauth_requests (id, client_id, redirect_uri, code_challenge, state, created_at)
             VALUES (?, ?, ?, ?, ?, {NOW})"
        )))
        .bind(&id)
        .bind(client_id)
        .bind(&redirect)
        .bind(challenge)
        .bind(st)
        .execute(&state.db)
        .await
    }
    .await;
    if let Err(e) = saved {
        tracing::warn!(error = %e, "cannot save an OAuth request");
        return back("server_error", "cannot start the sign-in");
    }
    Redirect::to(&format!("/connect-agent?request={id}")).into_response()
}

#[derive(Deserialize)]
struct TokenRequest {
    grant_type: Option<String>,
    code: Option<String>,
    redirect_uri: Option<String>,
    client_id: Option<String>,
    code_verifier: Option<String>,
}

/// Exchanges a one-time code for an API token.
async fn token(State(state): State<AppState>, Form(form): Form<TokenRequest>) -> Response {
    let bad =
        |error: &str, description: &str| oauth_error(StatusCode::BAD_REQUEST, error, description);
    if form.grant_type.as_deref() != Some("authorization_code") {
        return bad(
            "unsupported_grant_type",
            "only authorization_code: sign in again when the token expires",
        );
    }
    let (Some(code), Some(verifier)) = (form.code.as_deref(), form.code_verifier.as_deref()) else {
        return bad("invalid_request", "code and code_verifier are required");
    };
    // Used once: taken out whatever comes next.
    let row: Option<(String, String, String, i64, Scope, Option<u32>)> =
        match sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "DELETE FROM oauth_codes WHERE code_hash = ?
               AND created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-{CODE_SECONDS} seconds')
             RETURNING client_id, redirect_uri, code_challenge, user_id, scope, expires_days"
        )))
        .bind(token_hash(code))
        .fetch_optional(&state.db)
        .await
        {
            Ok(row) => row,
            Err(e) => {
                tracing::warn!(error = %e, "cannot read an OAuth code");
                return oauth_error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "server_error",
                    "try again",
                );
            }
        };
    let Some((client_id, redirect, challenge, user_id, scope, days)) = row else {
        return bad(
            "invalid_grant",
            "the code is unknown, used or expired: sign in again",
        );
    };
    if form.client_id.as_deref().is_some_and(|c| c != client_id)
        || form.redirect_uri.as_deref().is_some_and(|r| r != redirect)
    {
        return bad(
            "invalid_grant",
            "the code was given to another client or redirect",
        );
    }
    let computed = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    if !(43..=128).contains(&verifier.len()) || computed != challenge {
        return bad(
            "invalid_grant",
            "code_verifier doesn't match the code_challenge",
        );
    }
    let Some((name, _)) = client(&state, &client_id).await else {
        return bad("invalid_client", "unknown client: register again");
    };
    let made = async {
        let (_, secret) = auth::create_api_token(&state.db, user_id, &name, scope, days).await?;
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE oauth_clients SET used_at = {NOW} WHERE id = ?"
        )))
        .bind(&client_id)
        .execute(&state.db)
        .await?;
        Ok::<_, ApiError>(secret)
    }
    .await;
    let secret = match made {
        Ok(secret) => secret,
        Err(e) => {
            tracing::warn!(error = ?e, "cannot make an agent's token");
            return oauth_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "server_error",
                "try again",
            );
        }
    };
    let mut answer = json!({
        "access_token": secret,
        "token_type": "Bearer",
        "scope": scope.name(),
    });
    if let Some(days) = days {
        answer["expires_in"] = json!(i64::from(days) * 86_400);
    }
    (
        [
            (header::CACHE_CONTROL, "no-store"),
            (header::PRAGMA, "no-cache"),
        ],
        Json(answer),
    )
        .into_response()
}

// ---- The consent page's API (a signed-in device) ----

/// An agent asking to connect, as the consent page shows it.
#[derive(Debug, Serialize, ToSchema)]
pub struct AgentRequest {
    /// The name the agent gave itself, like "Claude Code".
    pub client_name: String,
    /// Where the person is sent back: the host, or the app's scheme (`cursor`).
    pub return_to: String,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ApproveAgent {
    /// Who it acts as: one of the caller's profiles; null: the caller.
    pub profile_id: Option<i64>,
    pub scope: Scope,
    /// Days until it stops working (1 to 3650); null: never.
    pub expires_days: Option<u32>,
}

/// Where to send the browser back to the agent.
#[derive(Debug, Serialize, ToSchema)]
pub struct AgentRedirect {
    pub redirect: String,
}

async fn pending(
    state: &AppState,
    id: &str,
) -> Result<(String, String, String, Option<String>), ApiError> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT client_id, redirect_uri, code_challenge, state FROM oauth_requests
         WHERE id = ? AND created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-{REQUEST_MINUTES} minutes')"
    )))
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)
}

/// Only the account holder, from a signed-in app, connects agents (as with API tokens).
fn holder(current: &CurrentUser) -> Result<(), ApiError> {
    crate::api::tokens::from_device(current)?;
    if current.user.profile_of.is_some() {
        return Err(ApiError::Rejected(
            StatusCode::FORBIDDEN,
            "a profile can't connect agents: the account holder does, for it".into(),
        ));
    }
    Ok(())
}

/// The agent a sign-in is for.
#[utoipa::path(operation_id = "get_agent_request", get, path = "/oauth/requests/{id}", tag = "me",
    params(("id" = String, Path, description = "The sign-in's id, from the consent page's address")),
    responses((status = 200, body = AgentRequest), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn request(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<String>,
) -> Result<Json<AgentRequest>, ApiError> {
    holder(&current)?;
    let (client_id, redirect, _, _) = pending(&state, &id).await?;
    let (client_name, _) = client(&state, &client_id).await.ok_or(ApiError::NotFound)?;
    let url = Url::parse(&redirect).map_err(|_| ApiError::NotFound)?;
    let return_to = url
        .host_str()
        .map(str::to_owned)
        .unwrap_or_else(|| url.scheme().to_owned());
    Ok(Json(AgentRequest {
        client_name,
        return_to,
    }))
}

/// Connects the agent: it gets a one-time code for a token acting as the chosen person.
#[utoipa::path(operation_id = "approve_agent_request", post, path = "/oauth/requests/{id}/approve", tag = "me",
    params(("id" = String, Path, description = "The sign-in's id")), request_body = ApproveAgent,
    responses((status = 200, body = AgentRedirect), (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn approve(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<String>,
    ApiJson(body): ApiJson<ApproveAgent>,
) -> Result<Json<AgentRedirect>, ApiError> {
    holder(&current)?;
    if body.expires_days.is_some_and(|d| !(1..=3650).contains(&d)) {
        return Err(ApiError::BadRequest(
            "expires_days must be 1 to 3650".into(),
        ));
    }
    let person = body.profile_id.unwrap_or(current.user.id);
    let role: Role =
        sqlx::query_scalar("SELECT role FROM users WHERE id = ?1 AND (id = ?2 OR profile_of = ?2)")
            .bind(person)
            .bind(current.user.id)
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| ApiError::BadRequest("profile_id isn't one of your profiles".into()))?;
    if body.scope == Scope::Manage && !matches!(role, Role::Owner | Role::Admin) {
        return Err(ApiError::BadRequest(
            "the manage level is for admins: it runs the server".into(),
        ));
    }
    let (client_id, redirect, challenge, st) = pending(&state, &id).await?;
    let code = random_secret("");
    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM oauth_requests WHERE id = ?")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "DELETE FROM oauth_codes
         WHERE created_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-{CODE_SECONDS} seconds')"
    )))
    .execute(&mut *tx)
    .await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO oauth_codes (code_hash, client_id, redirect_uri, code_challenge, user_id, scope,
                                  expires_days, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, {NOW})"
    )))
    .bind(token_hash(&code))
    .bind(&client_id)
    .bind(&redirect)
    .bind(&challenge)
    .bind(person)
    .bind(body.scope)
    .bind(body.expires_days)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    let mut pairs = vec![("code", code.as_str())];
    if let Some(st) = st.as_deref() {
        pairs.push(("state", st));
    }
    Ok(Json(AgentRedirect {
        redirect: with_query(&redirect, &pairs),
    }))
}

/// Refuses the agent: it's told the person said no.
#[utoipa::path(operation_id = "deny_agent_request", post, path = "/oauth/requests/{id}/deny", tag = "me",
    params(("id" = String, Path, description = "The sign-in's id")),
    responses((status = 200, body = AgentRedirect), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn deny(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<String>,
) -> Result<Json<AgentRedirect>, ApiError> {
    holder(&current)?;
    let (_, redirect, _, st) = pending(&state, &id).await?;
    sqlx::query("DELETE FROM oauth_requests WHERE id = ?")
        .bind(&id)
        .execute(&state.db)
        .await?;
    let mut pairs = vec![
        ("error", "access_denied"),
        ("error_description", "the person refused"),
    ];
    if let Some(st) = st.as_deref() {
        pairs.push(("state", st));
    }
    Ok(Json(AgentRedirect {
        redirect: with_query(&redirect, &pairs),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redirects_are_https_local_http_or_an_apps_scheme() {
        assert!(redirect_allowed("http://localhost:33418/callback"));
        assert!(redirect_allowed("http://127.0.0.1:1455/auth/callback"));
        assert!(redirect_allowed("https://claude.ai/api/mcp/auth_callback"));
        assert!(redirect_allowed(
            "cursor://anysphere.cursor-retrieval/oauth/callback"
        ));
        assert!(!redirect_allowed("http://evil.example/callback"));
        assert!(!redirect_allowed("javascript:alert(1)"));
        assert!(!redirect_allowed("https://x.example/cb#frag"));
        assert!(!redirect_allowed("not a url"));
    }

    #[test]
    fn a_local_redirect_may_change_port_but_nothing_else() {
        let registered = vec!["http://127.0.0.1:5000/callback".to_owned()];
        assert!(redirect_matches(
            &registered,
            "http://127.0.0.1:61234/callback"
        ));
        assert!(!redirect_matches(
            &registered,
            "http://127.0.0.1:61234/other"
        ));
        assert!(!redirect_matches(
            &registered,
            "http://localhost:5000/callback"
        ));
        let remote = vec!["https://claude.ai/cb".to_owned()];
        assert!(!redirect_matches(&remote, "https://claude.ai/cb2"));
    }

    #[test]
    fn the_base_follows_the_host_and_a_proxys_protocol() {
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, "media.example:8730".parse().unwrap());
        assert_eq!(base(&headers), "http://media.example:8730");
        headers.insert("x-forwarded-proto", "https".parse().unwrap());
        headers.insert("x-forwarded-host", "lithium.example".parse().unwrap());
        assert_eq!(base(&headers), "https://lithium.example");
        headers.insert(header::HOST, "bad\"host".parse().unwrap());
        headers.remove("x-forwarded-host");
        assert_eq!(base(&headers), "https://localhost");
    }
}
