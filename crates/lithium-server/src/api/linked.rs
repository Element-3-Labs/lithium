//! Linked servers (see `crate::linked`).
//!
//! Sharing side: link codes, the servers linked to this one (their limits, activity, removal),
//! and what a linked server reads (`/federation/…`). Linking side: the servers this one shows
//! (`/links`), their libraries' places here, and the relay of their streams.

use axum::extract::{Path, RawQuery, State};
use axum::http::{HeaderMap, Method, StatusCode};
use axum::response::Response;
use axum::{Extension, Json};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::api::federation::{server_key, server_name};
use crate::auth::{self, Admin, CurrentUser, NOW};
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};
use crate::linked::music::{CatalogAlbum, CatalogTrack, MusicPage};
use crate::linked::{
    self, CallError, CatalogEpisode, CatalogFile, CatalogPage, CatalogTitle, Shared, SharedLibrary,
    VERSION,
};
use crate::remote::RemotePeer;

const DEFAULT_DAYS: u32 = 7;
const MAX_DAYS: u32 = 30;
/// Where apps reach this server directly, given to the servers linked to it.
const SETTING_ADDRESS: &str = "link_address";

// ---- Sharing side ----

#[derive(Debug, Deserialize, ToSchema)]
pub struct CreateLinkCode {
    /// Movies, shows, other videos and music libraries to share.
    pub library_ids: Vec<i64>,
    /// Streams the linked server may play at once; unlimited when absent.
    pub max_streams: Option<i64>,
    /// Bits per second at most for each stream; original quality when absent.
    pub max_bitrate: Option<i64>,
    /// Whether the linked server may download the files it sees (no by default).
    #[serde(default)]
    pub can_copy: bool,
    /// 1 to 30 (7 by default).
    pub expires_in_days: Option<u32>,
}

/// A pending link code. The code itself is only in `link`, once, when it's made.
#[derive(Debug, Serialize, ToSchema)]
pub struct ServerLinkCode {
    pub id: i64,
    pub library_ids: Vec<i64>,
    pub max_streams: Option<i64>,
    pub max_bitrate: Option<i64>,
    pub can_copy: bool,
    pub created_at: String,
    pub expires_at: String,
    /// `lithium://link/<server>/<code>`: pasted in the other server's Linked servers.
    pub link: Option<String>,
}

#[derive(sqlx::FromRow)]
struct CodeRow {
    id: i64,
    library_ids: Option<String>,
    max_streams: Option<i64>,
    max_bitrate: Option<i64>,
    can_copy: bool,
    created_at: String,
    expires_at: String,
}

fn ids(list: Option<String>) -> Vec<i64> {
    list.unwrap_or_default()
        .split(',')
        .filter_map(|id| id.parse().ok())
        .collect()
}

impl From<CodeRow> for ServerLinkCode {
    fn from(row: CodeRow) -> Self {
        Self {
            id: row.id,
            library_ids: ids(row.library_ids),
            max_streams: row.max_streams,
            max_bitrate: row.max_bitrate,
            can_copy: row.can_copy,
            created_at: row.created_at,
            expires_at: row.expires_at,
            link: None,
        }
    }
}

async fn codes(state: &AppState, id: Option<i64>) -> Result<Vec<ServerLinkCode>, ApiError> {
    let rows: Vec<CodeRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT i.id, (SELECT group_concat(library_id) FROM invite_libraries WHERE invite_id = i.id) AS library_ids,
                i.max_streams, i.max_bitrate, i.can_copy, i.created_at, i.expires_at
         FROM invites i
         WHERE i.kind = 'link' AND i.used_at IS NULL AND i.expires_at > {NOW} AND (?1 IS NULL OR i.id = ?1)
         ORDER BY i.id DESC"
    )))
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(rows.into_iter().map(ServerLinkCode::from).collect())
}

fn check_limits(max_streams: Option<i64>, max_bitrate: Option<i64>) -> Result<(), ApiError> {
    if max_streams.is_some_and(|n| !(1..=100).contains(&n)) {
        return Err(ApiError::BadRequest("max_streams is 1 to 100".into()));
    }
    if max_bitrate.is_some_and(|b| b < 100_000) {
        return Err(ApiError::BadRequest(
            "max_bitrate is at least 100000 (bits per second)".into(),
        ));
    }
    Ok(())
}

/// Libraries that can be shared with a linked server: movies, shows and other videos on folders.
async fn check_libraries(
    conn: &mut sqlx::SqliteConnection,
    library_ids: &[i64],
) -> Result<(), ApiError> {
    for id in library_ids {
        let ok: Option<i64> = sqlx::query_scalar(
            "SELECT id FROM libraries WHERE id = ? AND kind IN ('movies', 'shows', 'other', 'music') AND source = 'folders'",
        )
        .bind(id)
        .fetch_optional(&mut *conn)
        .await?;
        if ok.is_none() {
            return Err(ApiError::BadRequest(format!(
                "library {id} can't be shared with a server: only movies, shows, other videos and music libraries on folders"
            )));
        }
    }
    Ok(())
}

/// Makes a link code: another server's admin links with it, and that server's people see the
/// chosen libraries.
#[utoipa::path(operation_id = "create_link_code", post, path = "/server-links/codes", tag = "users",
    request_body = CreateLinkCode,
    responses((status = 201, body = ServerLinkCode), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn create_code(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiJson(body): ApiJson<CreateLinkCode>,
) -> Result<(StatusCode, Json<ServerLinkCode>), ApiError> {
    let days = body.expires_in_days.unwrap_or(DEFAULT_DAYS);
    if !(1..=MAX_DAYS).contains(&days) {
        return Err(ApiError::BadRequest(format!(
            "expires_in_days must be 1 to {MAX_DAYS}"
        )));
    }
    check_limits(body.max_streams, body.max_bitrate)?;
    let mut library_ids = body.library_ids;
    library_ids.sort_unstable();
    library_ids.dedup();
    if library_ids.is_empty() {
        return Err(ApiError::BadRequest("choose at least one library".into()));
    }
    let code = auth::random_secret("lnk_");
    let mut tx = crate::db::begin_write(&state.db).await?;
    check_libraries(&mut tx, &library_ids).await?;
    let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO invites (code_hash, created_by, role, kind, max_streams, max_bitrate, can_copy, created_at, expires_at)
         VALUES (?, ?, 'user', 'link', ?, ?, ?, {NOW}, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?)) RETURNING id"
    )))
    .bind(auth::token_hash(&code))
    .bind(current.user.id)
    .bind(body.max_streams)
    .bind(body.max_bitrate)
    .bind(body.can_copy)
    .bind(format!("+{days} days"))
    .fetch_one(&mut *tx)
    .await?;
    for library_id in &library_ids {
        sqlx::query("INSERT INTO invite_libraries (invite_id, library_id) VALUES (?, ?)")
            .bind(id)
            .bind(library_id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    let mut made = codes(&state, Some(id))
        .await?
        .pop()
        .ok_or(ApiError::NotFound)?;
    // The verified public name reads better than the key (as friend invites).
    let name = crate::metadata::setting(&state.db, crate::public_name::SETTING_NAME).await?;
    let verified = crate::metadata::setting(&state.db, crate::public_name::SETTING_STATUS)
        .await?
        .as_deref()
        == Some("verified");
    let server = name
        .filter(|_| verified)
        .unwrap_or_else(|| state.identity.public_key.clone());
    made.link = Some(format!("lithium://link/{server}/{code}"));
    Ok((StatusCode::CREATED, Json(made)))
}

/// Pending link codes, newest first. Revoke one with `DELETE /invites/{id}`.
#[utoipa::path(operation_id = "list_link_codes", get, path = "/server-links/codes", tag = "users",
    responses((status = 200, body = Vec<ServerLinkCode>), (status = 403, body = crate::error::Problem)))]
pub async fn list_codes(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<Vec<ServerLinkCode>>, ApiError> {
    Ok(Json(codes(&state, None).await?))
}

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct RecentPlay {
    pub item_id: i64,
    pub title: String,
    pub at: String,
    /// Downloaded to that server, not played.
    pub copied: bool,
}

/// A server linked to this one: what it may see and play, and what it plays.
#[derive(Debug, Serialize, ToSchema)]
pub struct ServerLink {
    /// Its account here.
    pub id: i64,
    pub name: String,
    pub server_key: String,
    pub library_ids: Vec<i64>,
    pub max_streams: Option<i64>,
    pub max_bitrate: Option<i64>,
    /// Whether it may download the files it sees.
    pub can_copy: bool,
    pub created_at: String,
    /// Streams playing now.
    pub streams: i64,
    /// The newest titles it played (never who played them: that stays on its server).
    pub recent: Vec<RecentPlay>,
}

#[allow(clippy::type_complexity)]
async fn server_links(state: &AppState, id: Option<i64>) -> Result<Vec<ServerLink>, ApiError> {
    let rows: Vec<(
        i64,
        String,
        String,
        Option<String>,
        Option<i64>,
        Option<i64>,
        bool,
        String,
    )> = sqlx::query_as(
        "SELECT u.id, u.display_name, u.home_key,
                    (SELECT group_concat(library_id) FROM library_access WHERE user_id = u.id),
                    s.max_streams, s.max_bitrate, s.can_copy, s.created_at
             FROM server_links s JOIN users u ON u.id = s.user_id
             WHERE ?1 IS NULL OR u.id = ?1 ORDER BY u.display_name COLLATE NOCASE",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    let mut links = Vec::new();
    for (id, name, server_key, libraries, max_streams, max_bitrate, can_copy, created_at) in rows {
        let recent = sqlx::query_as(
            "SELECT p.item_id, i.title, p.at, p.copied FROM link_plays p JOIN items i ON i.id = p.item_id
             WHERE p.user_id = ? ORDER BY p.at DESC, p.rowid DESC",
        )
        .bind(id)
        .fetch_all(&state.db)
        .await?;
        links.push(ServerLink {
            id,
            name,
            server_key,
            library_ids: ids(libraries),
            max_streams,
            max_bitrate,
            can_copy,
            created_at,
            streams: state.transcoder.playing(id, None) as i64,
            recent,
        });
    }
    Ok(links)
}

/// Servers linked to this one.
#[utoipa::path(operation_id = "list_server_links", get, path = "/server-links", tag = "users",
    responses((status = 200, body = Vec<ServerLink>), (status = 403, body = crate::error::Problem)))]
pub async fn list_server_links(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<Vec<ServerLink>>, ApiError> {
    Ok(Json(server_links(&state, None).await?))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateServerLink {
    pub library_ids: Vec<i64>,
    pub max_streams: Option<i64>,
    pub max_bitrate: Option<i64>,
    /// Whether it may download the files it sees; unchanged when absent.
    pub can_copy: Option<bool>,
}

/// Changes what a linked server may see and play. Its server follows within a minute.
#[utoipa::path(operation_id = "update_server_link", put, path = "/server-links/{id}", tag = "users",
    params(("id" = i64, Path, description = "The linked server's account id")),
    request_body = UpdateServerLink,
    responses((status = 200, body = ServerLink), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn update_server_link(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<UpdateServerLink>,
) -> Result<Json<ServerLink>, ApiError> {
    set_terms(&state, id, &body).await?;
    Ok(Json(
        server_links(&state, Some(id))
            .await?
            .pop()
            .ok_or(ApiError::NotFound)?,
    ))
}

/// What the linked server with account `id` may see and play.
async fn set_terms(state: &AppState, id: i64, body: &UpdateServerLink) -> Result<(), ApiError> {
    check_limits(body.max_streams, body.max_bitrate)?;
    let mut tx = crate::db::begin_write(&state.db).await?;
    check_libraries(&mut tx, &body.library_ids).await?;
    let updated =
        sqlx::query("UPDATE server_links SET max_streams = ?, max_bitrate = ?, can_copy = coalesce(?, can_copy) WHERE user_id = ?")
            .bind(body.max_streams)
            .bind(body.max_bitrate)
            .bind(body.can_copy)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    if updated.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    sqlx::query("DELETE FROM library_access WHERE user_id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    for library_id in &body.library_ids {
        sqlx::query("INSERT OR IGNORE INTO library_access (library_id, user_id) VALUES (?, ?)")
            .bind(library_id)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// Ends a link, both ways: the linked server's account and tokens go; it shows none of this server's titles
/// from its next check.
#[utoipa::path(operation_id = "remove_server_link", delete, path = "/server-links/{id}", tag = "users",
    params(("id" = i64, Path, description = "The linked server's account id")),
    responses((status = 204, description = "Removed"), (status = 404, body = crate::error::Problem)))]
pub async fn remove_server_link(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    let key: String = sqlx::query_scalar(
        "SELECT home_key FROM users WHERE id = ? AND id IN (SELECT user_id FROM server_links)",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)?;
    let link: Option<i64> = sqlx::query_scalar("SELECT id FROM links WHERE server_key = ?")
        .bind(&key)
        .fetch_optional(&state.db)
        .await?;
    if let Some(link) = link
        && let Some(link) = linked::link(&state, link).await?
    {
        linked::end(&state, link).await?;
    }
    sqlx::query("DELETE FROM users WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct LinkAddress {
    /// `https://…`: linked servers' apps stream from it directly. Without it, streams go
    /// through their own server.
    pub address: Option<String>,
}

/// Where linked servers' apps reach this server directly.
#[utoipa::path(operation_id = "get_link_address", get, path = "/server-links/address", tag = "users",
    responses((status = 200, body = LinkAddress), (status = 403, body = crate::error::Problem)))]
pub async fn get_address(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<LinkAddress>, ApiError> {
    Ok(Json(LinkAddress {
        address: crate::metadata::setting(&state.db, SETTING_ADDRESS).await?,
    }))
}

/// Sets (or clears) the address linked servers' apps stream from.
#[utoipa::path(operation_id = "put_link_address", put, path = "/server-links/address", tag = "users",
    request_body = LinkAddress,
    responses((status = 200, body = LinkAddress), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn put_address(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<LinkAddress>,
) -> Result<Json<LinkAddress>, ApiError> {
    let address = body
        .address
        .map(|a| a.trim().trim_end_matches('/').to_owned())
        .filter(|a| !a.is_empty());
    if let Some(address) = &address {
        let parsed = reqwest::Url::parse(address)
            .map_err(|_| ApiError::BadRequest("the address is a URL: https://…".into()))?;
        if parsed.scheme() != "https" || parsed.host_str().is_none() || parsed.path() != "/" {
            return Err(ApiError::BadRequest(
                "the address is https://<host>[:port], with nothing after".into(),
            ));
        }
    }
    crate::metadata::set_setting(&state.db, SETTING_ADDRESS, address.as_deref()).await?;
    Ok(Json(LinkAddress { address }))
}

// ---- Between servers ----

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct LinkRequest {
    pub code: String,
    /// The linking server's name.
    pub server_name: String,
    pub link_version: i64,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct LinkJoined {
    pub token: String,
    pub server_key: String,
    pub server_name: String,
    pub link_version: i64,
}

/// Redeems a link code for the calling server. Only over iroh: the caller's key comes from the
/// connection's handshake.
#[utoipa::path(operation_id = "federation_link", post, path = "/federation/link", tag = "auth", security(()),
    request_body = LinkRequest,
    responses(
        (status = 200, body = LinkJoined),
        (status = 400, body = crate::error::Problem),
        (status = 403, description = "Not over a server-to-server connection", body = crate::error::Problem),
        (status = 404, description = "Unknown, revoked or expired", body = crate::error::Problem),
        (status = 409, description = "Already used", body = crate::error::Problem),
        (status = 426, description = "Another link version", body = crate::error::Problem),
        (status = 429, body = crate::error::Problem),
    ))]
pub async fn join(
    State(state): State<AppState>,
    peer: Option<Extension<RemotePeer>>,
    ApiJson(body): ApiJson<LinkRequest>,
) -> Result<Json<LinkJoined>, ApiError> {
    let Some(Extension(RemotePeer(key))) = peer else {
        return Err(ApiError::Forbidden);
    };
    if key == state.identity.public_key {
        return Err(ApiError::BadRequest("a server can't link to itself".into()));
    }
    let own = server_name(&state).await?;
    if body.link_version != VERSION {
        let older = if body.link_version < VERSION {
            body.server_name.as_str()
        } else {
            own.as_str()
        };
        return Err(ApiError::Rejected(
            StatusCode::UPGRADE_REQUIRED,
            format!("{older} needs to update Lithium to link these servers"),
        ));
    }
    let name = auth::validate_display_name(&body.server_name)?;
    let throttle = format!("link:{}", auth::token_hash(&body.code));
    state.throttle.check(&throttle)?;
    let result = redeem(&state, &body.code, &key, &name).await;
    match &result {
        Ok(_) => state.throttle.succeeded(&throttle),
        Err(_) => state.throttle.failed(&throttle),
    }
    let user = result?;
    tracing::info!(server = %key, name = %name, "server linked");
    let token = auth::create_session(&state.db, user, &format!("{name} (linked server)")).await?;
    Ok(Json(LinkJoined {
        token,
        server_key: state.identity.public_key.clone(),
        server_name: own,
        link_version: VERSION,
    }))
}

/// Claims the code and makes (or renews) the linking server's account; returns its id.
async fn redeem(state: &AppState, code: &str, key: &str, name: &str) -> Result<i64, ApiError> {
    let invite = crate::api::invites::by_code(state, code, "link").await?;
    let mut tx = crate::db::begin_write(&state.db).await?;
    let claimed = sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE invites SET used_at = {NOW} WHERE id = ? AND used_at IS NULL AND expires_at > {NOW}"
    )))
    .bind(invite.id)
    .execute(&mut *tx)
    .await?;
    if claimed.rows_affected() == 0 {
        return Err(ApiError::Conflict("this link code was already used".into()));
    }
    let user = linked::account(&mut tx, key, name).await?;
    sqlx::query("UPDATE invites SET used_by = ? WHERE id = ?")
        .bind(user)
        .bind(invite.id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO server_links (user_id, max_streams, max_bitrate, can_copy, created_at)
         SELECT ?, max_streams, max_bitrate, can_copy, {NOW} FROM invites WHERE id = ?
         ON CONFLICT (user_id) DO UPDATE SET max_streams = excluded.max_streams, max_bitrate = excluded.max_bitrate,
            can_copy = excluded.can_copy"
    )))
    .bind(user)
    .bind(invite.id)
    .execute(&mut *tx)
    .await?;
    sqlx::query("DELETE FROM library_access WHERE user_id = ?")
        .bind(user)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT OR IGNORE INTO library_access (library_id, user_id)
         SELECT library_id, ? FROM invite_libraries WHERE invite_id = ?",
    )
    .bind(user)
    .bind(invite.id)
    .execute(&mut *tx)
    .await?;
    // Linked already the other way: from now on it holds its token for this server.
    sqlx::query("UPDATE links SET returned = 1 WHERE server_key = ?")
        .bind(key)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(user)
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct LinkBack {
    /// The token of this server's account on the calling one.
    pub token: String,
}

/// The server that linked to this one gives it an account in return: the link goes both ways. Only
/// over iroh, from the server the account is for.
#[utoipa::path(operation_id = "federation_back", post, path = "/federation/back", tag = "auth",
    request_body = LinkBack,
    responses((status = 204, description = "Taken"), (status = 403, body = crate::error::Problem)))]
pub async fn back(
    State(state): State<AppState>,
    current: CurrentUser,
    peer: Option<Extension<RemotePeer>>,
    ApiJson(body): ApiJson<LinkBack>,
) -> Result<StatusCode, ApiError> {
    link_account(&state, &current).await?;
    let (key, name): (String, String) =
        sqlx::query_as("SELECT home_key, display_name FROM users WHERE id = ?")
            .bind(current.user.id)
            .fetch_one(&state.db)
            .await?;
    if peer.is_none_or(|Extension(RemotePeer(peer))| peer != key) {
        return Err(ApiError::Forbidden);
    }
    let id = save_link(&state, &key, &name, &body.token, true).await?;
    // Not waited for: the caller waits for this answer, and the copy asks it what it shares.
    tokio::spawn(async move {
        if let Err(e) = linked::sync(&state, id, true).await {
            tracing::warn!(link = id, error = %e, "cannot copy a linked server's catalog");
        }
    });
    Ok(StatusCode::NO_CONTENT)
}

/// Records (or renews) the link to the server `key`, with its `token` there; returns its id.
async fn save_link(
    state: &AppState,
    key: &str,
    name: &str,
    token: &str,
    returned: bool,
) -> Result<i64, ApiError> {
    let token = state
        .shares
        .secrets
        .seal(token)
        .map_err(anyhow::Error::from)?;
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO links (server_key, server_name, token, returned, status, created_at, checked_at)
         VALUES (?, ?, ?, ?, 'active', {NOW}, {NOW})
         ON CONFLICT (server_key) DO UPDATE SET server_name = excluded.server_name, token = excluded.token,
            returned = excluded.returned, status = 'active', error = NULL, stamp = NULL, checked_at = excluded.checked_at
         RETURNING id"
    )))
    .bind(key)
    .bind(name)
    .bind(&token)
    .bind(returned)
    .fetch_one(&state.db)
    .await?)
}

/// Only a linked server's account reads what is shared with it.
pub(super) async fn link_account(state: &AppState, current: &CurrentUser) -> Result<(), ApiError> {
    let linked: Option<i64> =
        sqlx::query_scalar("SELECT user_id FROM server_links WHERE user_id = ?")
            .bind(current.user.id)
            .fetch_optional(&state.db)
            .await?;
    linked.map(|_| ()).ok_or(ApiError::Forbidden)
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct SharedQuery {
    /// The calling server can show music (those from before music links can't).
    #[serde(default)]
    pub music: bool,
}

/// What this server shares with the calling linked server, and a stamp of it all.
#[utoipa::path(operation_id = "federation_shared", get, path = "/federation/shared", tag = "auth",
    params(SharedQuery),
    responses((status = 200, body = Shared), (status = 403, body = crate::error::Problem)))]
pub async fn shared(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<SharedQuery>,
) -> Result<Json<Shared>, ApiError> {
    link_account(&state, &current).await?;
    let libraries: Vec<(i64, String, String)> = sqlx::query_as(
        "SELECT l.id, l.name, l.kind FROM libraries l JOIN library_access a ON a.library_id = l.id
         WHERE a.user_id = ? AND l.source = 'folders'
           AND (l.kind IN ('movies', 'shows', 'other') OR (?2 AND l.kind = 'music'))
         ORDER BY l.id",
    )
    .bind(current.user.id)
    .bind(query.music)
    .fetch_all(&state.db)
    .await?;
    // Songs are analyzed over hours: what's left counts by thousands, so each step isn't a new copy.
    let stamp: String = sqlx::query_scalar(
        "SELECT count(f.id) || '-' || coalesce(max(f.id), 0) || '-' || coalesce(sum(f.id), 0) || '-'
                || coalesce(max(i.metadata_updated_at), '') || '-'
                || coalesce((SELECT max(metadata_updated_at) FROM items WHERE kind IN ('artist', 'album')
                     AND link_id IS NULL AND library_id IN (SELECT library_id FROM library_access WHERE user_id = ?1)), '') || '-'
                || (SELECT (count(*) FILTER (WHERE m.probe IS NULL AND m.probe_error IS NULL) + 999) / 1000 || '.'
                        || (count(*) FILTER (WHERE m.loudness IS NULL AND m.loudness_error IS NULL) + 999) / 1000 || '.'
                        || (count(*) FILTER (WHERE t.genre_pending != 0 OR t.mb_genres_pending != 0) + 999) / 1000 || '.'
                        || (count(*) FILTER (WHERE s.item_id IS NULL) + 999) / 1000
                    FROM items t JOIN media_files m ON m.item_id = t.id LEFT JOIN track_sounds s ON s.item_id = t.id
                    WHERE t.kind = 'track' AND t.library_id IN (SELECT library_id FROM library_access WHERE user_id = ?1)) || '-'
                || coalesce((SELECT group_concat(library_id) FROM
                     (SELECT library_id FROM library_access WHERE user_id = ?1 ORDER BY library_id)), '')
         FROM media_files f JOIN items i ON i.id = f.item_id
         WHERE f.library_id IN (SELECT library_id FROM library_access WHERE user_id = ?1)",
    )
    .bind(current.user.id)
    .fetch_one(&state.db)
    .await?;
    Ok(Json(Shared {
        server_name: server_name(&state).await?,
        address: crate::metadata::setting(&state.db, SETTING_ADDRESS).await?,
        stamp,
        libraries: libraries
            .into_iter()
            .map(|(id, name, kind)| SharedLibrary { id, name, kind })
            .collect(),
        link_version: VERSION,
        can_copy: sqlx::query_scalar("SELECT can_copy FROM server_links WHERE user_id = ?")
            .bind(current.user.id)
            .fetch_one(&state.db)
            .await?,
    }))
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct CatalogQuery {
    pub library: i64,
    /// The previous page's `next`.
    #[serde(default)]
    pub after: i64,
}

#[allow(clippy::type_complexity)]
async fn catalog_files(state: &AppState, item: i64) -> Result<Vec<CatalogFile>, ApiError> {
    let rows: Vec<(i64, i64, Option<i64>, Option<i64>, bool, Option<f64>)> = sqlx::query_as(
        "SELECT id, size, CAST(json_extract(probe, '$.video[0].width') AS INTEGER),
                CAST(json_extract(probe, '$.video[0].height') AS INTEGER),
                json_extract(probe, '$.video[0].hdr') IS NOT NULL,
                CAST(json_extract(probe, '$.duration') AS REAL)
         FROM media_files WHERE item_id = ? ORDER BY id",
    )
    .bind(item)
    .fetch_all(&state.db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|(id, size, width, height, hdr, length)| CatalogFile {
            id,
            size,
            width,
            height,
            hdr,
            length,
        })
        .collect())
}

/// One page of a shared library's movies, shows or videos, with their files.
#[utoipa::path(operation_id = "federation_catalog", get, path = "/federation/catalog", tag = "auth",
    params(CatalogQuery),
    responses((status = 200, body = CatalogPage), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn catalog(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<CatalogQuery>,
) -> Result<Json<CatalogPage>, ApiError> {
    link_account(&state, &current).await?;
    let shared: Option<i64> = sqlx::query_scalar(
        "SELECT library_id FROM library_access WHERE user_id = ? AND library_id = ?",
    )
    .bind(current.user.id)
    .bind(query.library)
    .fetch_optional(&state.db)
    .await?;
    if shared.is_none() {
        return Err(ApiError::NotFound);
    }
    let rows: Vec<CatalogTitle> = sqlx::query_as(
        "SELECT id, kind, title, year, overview, provider_id, coalesce(external_ids, '{}') AS external_ids,
                content_rating, min_age, poster_remote AS poster, backdrop_remote AS backdrop,
                metadata_updated_at AS updated, coalesce(genres, '[]') AS genres, tagline, runtime,
                coalesce(studios, '[]') AS studios, coalesce(scores, '[]') AS scores, air_date, trailer_key,
                (coalesce(local_poster, poster, poster_remote) IS NOT NULL OR link_poster = 1) AS has_poster,
                (coalesce(local_backdrop, backdrop, backdrop_remote) IS NOT NULL OR link_backdrop = 1) AS has_backdrop,
                metadata_status = 'matched' OR local_nfo IS NOT NULL AS matched
         FROM items WHERE library_id = ? AND parent_id IS NULL AND kind IN ('movie', 'show', 'video') AND id > ?
         ORDER BY id LIMIT ?",
    )
    .bind(query.library)
    .bind(query.after)
    .bind(linked::PAGE + 1)
    .fetch_all(&state.db)
    .await?;
    let more = rows.len() as i64 > linked::PAGE;
    let mut titles = Vec::new();
    for mut title in rows.into_iter().take(linked::PAGE as usize) {
        if title.kind == "show" {
            #[allow(clippy::type_complexity)]
            let rows: Vec<(i64, i64, i64, i64, String, Option<String>, Option<String>, bool)> = sqlx::query_as(
                "SELECT e.id, s.id, s.index_number, e.index_number, e.title, e.overview, e.air_date,
                        (coalesce(s.local_poster, s.poster, s.poster_remote) IS NOT NULL OR s.link_poster = 1)
                 FROM items e JOIN items s ON s.id = e.parent_id
                 WHERE s.parent_id = ? AND e.kind = 'episode' AND s.index_number IS NOT NULL AND e.index_number IS NOT NULL
                 ORDER BY s.index_number, e.index_number",
            )
            .bind(title.id)
            .fetch_all(&state.db)
            .await?;
            for (episode_id, season_id, season, episode, name, overview, air_date, season_poster) in
                rows
            {
                let files = catalog_files(&state, episode_id).await?;
                if !files.is_empty() {
                    title.episodes.push(CatalogEpisode {
                        id: Some(episode_id),
                        season_id: Some(season_id),
                        season,
                        episode,
                        title: name,
                        overview,
                        air_date,
                        season_poster,
                        files,
                    });
                }
            }
        }
        title.files = catalog_files(&state, title.id).await?;
        if title.files.is_empty() && title.episodes.is_empty() {
            continue;
        }
        titles.push(title);
    }
    let next = more.then(|| titles.last().map(|t| t.id)).flatten();
    // A page whose titles all had nothing to play still moves on.
    let next = match (more, next) {
        (true, None) => sqlx::query_scalar(
            "SELECT id FROM items WHERE library_id = ? AND parent_id IS NULL AND id > ? ORDER BY id LIMIT 1 OFFSET ?",
        )
        .bind(query.library)
        .bind(query.after)
        .bind(linked::PAGE - 1)
        .fetch_optional(&state.db)
        .await?,
        _ => next,
    };
    Ok(Json(CatalogPage { titles, next }))
}

/// One page of a shared music library's albums, each with its artist and songs: what they show, and
/// not where their files are.
#[utoipa::path(operation_id = "federation_music", get, path = "/federation/music", tag = "auth",
    params(CatalogQuery),
    responses((status = 200, body = MusicPage), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn music(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<CatalogQuery>,
) -> Result<Json<MusicPage>, ApiError> {
    link_account(&state, &current).await?;
    let shared: Option<i64> = sqlx::query_scalar(
        "SELECT a.library_id FROM library_access a JOIN libraries l ON l.id = a.library_id
         WHERE a.user_id = ? AND a.library_id = ? AND l.kind = 'music' AND l.source = 'folders'",
    )
    .bind(current.user.id)
    .bind(query.library)
    .fetch_optional(&state.db)
    .await?;
    if shared.is_none() {
        return Err(ApiError::NotFound);
    }
    // Only albums with files of this server's own: what came by a link isn't passed on.
    let ids: Vec<(i64, i64, Option<f64>, Option<f64>)> = sqlx::query_as(
        "SELECT i.id, i.parent_id, i.album_loudness, i.album_peak FROM items i
         WHERE i.library_id = ? AND i.kind = 'album' AND i.parent_id IS NOT NULL AND i.id > ?
           AND EXISTS (SELECT 1 FROM items t JOIN media_files f ON f.item_id = t.id WHERE t.parent_id = i.id)
         ORDER BY i.id LIMIT ?",
    )
    .bind(query.library)
    .bind(query.after)
    .bind(linked::PAGE)
    .fetch_all(&state.db)
    .await?;
    let next = (ids.len() as i64 == linked::PAGE)
        .then(|| ids.last().map(|a| a.0))
        .flatten();
    let mut albums = Vec::new();
    for (id, artist, loudness, peak) in ids {
        let mut tracks: Vec<CatalogTrack> = sqlx::query_as(
            "SELECT i.id, i.title, i.index_number AS number, i.genres, i.external_ids, f.id AS file_id, f.size,
                    f.path AS container, CAST(json_extract(f.probe, '$.duration') AS REAL) AS length,
                    CAST(json_extract(f.probe, '$.bitrate') AS INTEGER) AS bitrate,
                    json_extract(f.probe, '$.audio[0].codec') AS codec,
                    CAST(json_extract(f.probe, '$.audio[0].sample_rate') AS INTEGER) AS sample_rate,
                    CAST(json_extract(f.probe, '$.audio[0].channels') AS INTEGER) AS channels,
                    f.loudness, f.loudness_peak AS peak, NULL AS sound, s.model AS sound_model
             FROM items i JOIN media_files f ON f.id = (SELECT max(m.id) FROM media_files m WHERE m.item_id = i.id)
             LEFT JOIN track_sounds s ON s.item_id = i.id AND s.vector IS NOT NULL
             WHERE i.parent_id = ? AND i.kind = 'track' ORDER BY i.index_number, i.id",
        )
        .bind(id)
        .fetch_all(&state.db)
        .await?;
        let sounds: std::collections::HashMap<i64, Vec<u8>> = sqlx::query_as(
            "SELECT s.item_id, s.vector FROM track_sounds s JOIN items i ON i.id = s.item_id
             WHERE i.parent_id = ? AND s.vector IS NOT NULL",
        )
        .bind(id)
        .fetch_all(&state.db)
        .await?
        .into_iter()
        .collect();
        for track in &mut tracks {
            // Only the extension leaves this server.
            track.container = crate::media::container(std::path::Path::new(&track.container));
            track.sound = sounds.get(&track.id).map(|v| STANDARD.encode(v));
        }
        albums.push(CatalogAlbum {
            artist: music_info(&state, artist).await?,
            album: music_info(&state, id).await?,
            loudness,
            peak,
            tracks,
        });
    }
    Ok(Json(MusicPage { albums, next }))
}

/// An artist's or an album's info, and whether it has a picture here.
async fn music_info(state: &AppState, id: i64) -> Result<CatalogTitle, ApiError> {
    Ok(sqlx::query_as(
        "SELECT id, kind, title, year, overview, provider_id, coalesce(external_ids, '{}') AS external_ids,
                content_rating, min_age, NULL AS poster, NULL AS backdrop,
                coalesce(metadata_updated_at, '') || '-' || local_mtime AS updated,
                coalesce(genres, '[]') AS genres, NULL AS tagline, NULL AS runtime,
                coalesce(studios, '[]') AS studios, '[]' AS scores, air_date, NULL AS trailer_key,
                coalesce(local_poster, poster, poster_remote) IS NOT NULL AS has_poster, 0 AS has_backdrop, 1 AS matched
         FROM items WHERE id = ?",
    )
    .bind(id)
    .fetch_one(&state.db)
    .await?)
}

/// The linked server ends the link from its side: its account here goes, and its titles.
#[utoipa::path(operation_id = "federation_unlink", delete, path = "/federation/unlink", tag = "auth",
    responses((status = 204, description = "Removed"), (status = 403, body = crate::error::Problem)))]
pub async fn unlink(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<StatusCode, ApiError> {
    link_account(&state, &current).await?;
    let link: Option<i64> = sqlx::query_scalar(
        "SELECT l.id FROM links l JOIN users u ON u.home_key = l.server_key WHERE u.id = ?",
    )
    .bind(current.user.id)
    .fetch_optional(&state.db)
    .await?;
    if let Some(link) = link {
        linked::removed(&state, link).await?;
    }
    sqlx::query("DELETE FROM users WHERE id = ?")
        .bind(current.user.id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

// ---- Linking side ----

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct LinkLibrary {
    pub id: i64,
    pub name: String,
    /// `movies`, `shows`, `other` or `music`.
    pub kind: String,
    /// The library here that shows it; null: not shown.
    pub target_library_id: Option<i64>,
    /// Its titles here (a music library's: its albums).
    pub titles: i64,
}

/// A server whose libraries this one shows.
#[derive(Debug, Serialize, ToSchema)]
pub struct Link {
    pub id: i64,
    pub server_key: String,
    pub server_name: String,
    /// Where its streams come from: its own address, or null (through this server).
    pub address: Option<String>,
    /// `active`, `unreachable` or `removed` (by its admin).
    pub status: String,
    /// Why the last check failed.
    pub error: Option<String>,
    pub created_at: String,
    pub checked_at: Option<String>,
    /// Whether that server can show this one's libraries too; false until it runs a version with
    /// two-way links.
    pub two_way: bool,
    /// Whether this server may download the files that one shares.
    pub can_copy: bool,
    pub libraries: Vec<LinkLibrary>,
}

async fn links(state: &AppState, id: Option<i64>) -> Result<Vec<Link>, ApiError> {
    #[allow(clippy::type_complexity)]
    let rows: Vec<(i64, String, String, Option<String>, String, Option<String>, String, Option<String>, bool, bool)> =
        sqlx::query_as(
            "SELECT id, server_key, server_name, address, status, error, created_at, checked_at,
                    returned OR EXISTS (SELECT 1 FROM sessions s JOIN users u ON u.id = s.user_id
                                        WHERE u.home_key = server_key AND u.home_uid = 'link'), can_copy FROM links
             WHERE ?1 IS NULL OR id = ?1 ORDER BY server_name COLLATE NOCASE",
        )
        .bind(id)
        .fetch_all(&state.db)
        .await?;
    let mut list = Vec::new();
    for (
        id,
        server_key,
        server_name,
        address,
        status,
        error,
        created_at,
        checked_at,
        two_way,
        can_copy,
    ) in rows
    {
        let libraries = sqlx::query_as(
            "SELECT ll.id, ll.name, ll.kind, ll.target_library_id,
                    (SELECT count(DISTINCT CASE WHEN ll.kind = 'music' THEN p.id ELSE coalesce(p.parent_id, i.id) END) FROM linked_sources s
                     JOIN items i ON i.id = s.item_id LEFT JOIN items p ON p.id = i.parent_id
                     WHERE s.link_library_id = ll.id) AS titles
             FROM link_libraries ll WHERE ll.link_id = ? ORDER BY ll.name COLLATE NOCASE",
        )
        .bind(id)
        .fetch_all(&state.db)
        .await?;
        list.push(Link {
            id,
            server_key,
            server_name,
            address,
            status,
            error,
            created_at,
            checked_at,
            two_way,
            can_copy,
            libraries,
        });
    }
    Ok(list)
}

async fn one(state: &AppState, id: i64) -> Result<Link, ApiError> {
    links(state, Some(id))
        .await?
        .pop()
        .ok_or(ApiError::NotFound)
}

/// Servers whose libraries this one shows.
#[utoipa::path(operation_id = "list_links", get, path = "/linked-servers", tag = "libraries",
    responses((status = 200, body = Vec<Link>), (status = 403, body = crate::error::Problem)))]
pub async fn list_links(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<Vec<Link>>, ApiError> {
    Ok(Json(links(&state, None).await?))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct AddLink {
    /// `lithium://link/<server key or public name>/<code>`.
    pub link: String,
    /// This server's libraries it sees in return; absent: none, or those it saw already.
    pub library_ids: Option<Vec<i64>>,
    /// As for a link code.
    pub max_streams: Option<i64>,
    pub max_bitrate: Option<i64>,
    /// Whether it may download the files it sees.
    pub can_copy: Option<bool>,
}

/// Splits `lithium://link/<server>/<code>`.
fn parse_link(link: &str) -> Result<(String, String), ApiError> {
    let bad = || ApiError::BadRequest("this isn't a link code (lithium://link/…)".into());
    let rest = link
        .trim()
        .strip_prefix("lithium://link/")
        .ok_or_else(bad)?;
    let (server, code) = rest.split_once('/').ok_or_else(bad)?;
    let code = code.trim_end_matches('/');
    if server.is_empty() || !code.starts_with("lnk_") || code.contains('/') {
        return Err(bad());
    }
    Ok((server.to_owned(), code.to_owned()))
}

/// Links this server to another with its link code. Its libraries come not shown: place them.
#[utoipa::path(operation_id = "add_link", post, path = "/linked-servers", tag = "libraries", request_body = AddLink,
    responses(
        (status = 201, body = Link),
        (status = 400, description = "Not a link code, unknown, expired, or versions apart", body = crate::error::Problem),
        (status = 409, description = "Already used", body = crate::error::Problem),
        (status = 502, description = "That server can't be reached", body = crate::error::Problem),
    ))]
pub async fn add_link(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<AddLink>,
) -> Result<(StatusCode, Json<Link>), ApiError> {
    let (server, code) = parse_link(&body.link)?;
    let terms = body.library_ids.map(|library_ids| UpdateServerLink {
        library_ids,
        max_streams: body.max_streams,
        max_bitrate: body.max_bitrate,
        can_copy: body.can_copy,
    });
    // Before the code is used up.
    if let Some(terms) = &terms {
        check_limits(terms.max_streams, terms.max_bitrate)?;
        check_libraries(&mut *state.db.acquire().await?, &terms.library_ids).await?;
    }
    let key = server_key(&state, &server).await?;
    if key == state.identity.public_key {
        return Err(ApiError::BadRequest(
            "this code is this server's own".into(),
        ));
    }
    let request = LinkRequest {
        code,
        server_name: server_name(&state).await?,
        link_version: VERSION,
    };
    let body = serde_json::to_vec(&request).map_err(anyhow::Error::from)?;
    let answer = linked::send(
        &state,
        &key,
        Method::POST,
        "/api/v1/federation/link",
        None,
        Some(body),
    )
    .await;
    let joined: LinkJoined = match answer {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(anyhow::Error::from)?,
        Err(CallError::Refused(StatusCode::NOT_FOUND, _)) => {
            return Err(ApiError::BadRequest(
                "this link code is unknown or has expired".into(),
            ));
        }
        Err(CallError::Refused(StatusCode::CONFLICT, _)) => {
            return Err(ApiError::Conflict("this link code was already used".into()));
        }
        Err(CallError::Refused(StatusCode::TOO_MANY_REQUESTS, _)) => {
            return Err(ApiError::Rejected(
                StatusCode::TOO_MANY_REQUESTS,
                "too many tries; wait a few minutes".into(),
            ));
        }
        Err(CallError::Refused(StatusCode::BAD_REQUEST | StatusCode::UPGRADE_REQUIRED, detail)) => {
            return Err(ApiError::BadRequest(detail));
        }
        Err(CallError::Refused(status, detail)) => {
            return Err(ApiError::Rejected(
                StatusCode::BAD_GATEWAY,
                format!("the server refused: {detail} ({status})"),
            ));
        }
        Err(CallError::Unreachable(e)) => {
            return Err(ApiError::Rejected(
                StatusCode::BAD_GATEWAY,
                format!("couldn't reach that server: {e}"),
            ));
        }
    };
    if joined.server_key != key {
        return Err(ApiError::Rejected(
            StatusCode::BAD_GATEWAY,
            "the server answered with another key".into(),
        ));
    }
    let id = save_link(&state, &key, &joined.server_name, &joined.token, false).await?;
    if let Some(terms) = terms {
        // The account it is given while linking sees them from its first look.
        let mut tx = crate::db::begin_write(&state.db).await?;
        let user = linked::account(&mut tx, &key, &joined.server_name).await?;
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT OR IGNORE INTO server_links (user_id, created_at) VALUES (?, {NOW})"
        )))
        .bind(user)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        set_terms(&state, user, &terms).await?;
    }
    linked::sync(&state, id, true).await?;
    Ok((StatusCode::CREATED, Json(one(&state, id).await?)))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct PlaceLibrary {
    /// One of this server's libraries of the same kind; null with `new` false: not shown.
    pub target_library_id: Option<i64>,
    /// A new library, named after the shared one and its server.
    #[serde(default)]
    pub new: bool,
}

/// Where a linked server's library shows here: in one of this server's libraries, in a new one,
/// or nowhere. Its titles move there.
#[utoipa::path(operation_id = "place_link_library", put, path = "/linked-servers/{id}/libraries/{library}", tag = "libraries",
    params(("id" = i64, Path, description = "Link id"), ("library" = i64, Path, description = "The link's library id")),
    request_body = PlaceLibrary,
    responses((status = 200, body = Link), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn place_library(
    State(state): State<AppState>,
    _: Admin,
    ApiPath((id, library)): ApiPath<(i64, i64)>,
    ApiJson(body): ApiJson<PlaceLibrary>,
) -> Result<Json<Link>, ApiError> {
    let found: Option<(String, String, Option<i64>, String)> = sqlx::query_as(
        "SELECT ll.name, ll.kind, ll.target_library_id, l.server_name FROM link_libraries ll
         JOIN links l ON l.id = ll.link_id WHERE ll.id = ? AND ll.link_id = ?",
    )
    .bind(library)
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    let (name, kind, before, server) = found.ok_or(ApiError::NotFound)?;
    let target = if body.new {
        let made: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "INSERT INTO libraries (name, kind, created_at, link_id) VALUES (?, ?, {NOW}, ?) RETURNING id"
        )))
        .bind(format!("{name} · {server}"))
        .bind(&kind)
        .bind(id)
        .fetch_one(&state.db)
        .await?;
        Some(made)
    } else {
        if let Some(target) = body.target_library_id {
            let fits: Option<i64> = sqlx::query_scalar(
                "SELECT id FROM libraries WHERE id = ? AND kind = ? AND source = 'folders'",
            )
            .bind(target)
            .bind(&kind)
            .fetch_optional(&state.db)
            .await?;
            if fits.is_none() {
                return Err(ApiError::BadRequest(format!(
                    "it goes in a {kind} library of this server (not a streaming one)"
                )));
            }
        }
        body.target_library_id
    };
    if target != before {
        // Titles only this link brought move with it (their watch state too); this server's own
        // titles keep their place, and the link's files stay their sources.
        if let (Some(before), Some(target), "music") = (before, target, kind.as_str()) {
            linked::music::move_albums(&state, library, before, target).await?;
        } else if let (Some(before), Some(target)) = (before, target) {
            let tops: Vec<i64> = sqlx::query_scalar(
                "SELECT DISTINCT coalesce(g.id, p.id, i.id) FROM linked_sources s
                 JOIN items i ON i.id = s.item_id LEFT JOIN items p ON p.id = i.parent_id
                 LEFT JOIN items g ON g.id = p.parent_id
                 WHERE s.link_library_id = ?",
            )
            .bind(library)
            .fetch_all(&state.db)
            .await?;
            for top in tops {
                sqlx::query(
                    "UPDATE items SET library_id = ?3
                     WHERE library_id = ?2 AND (id = ?1 OR parent_id = ?1 OR parent_id IN (SELECT id FROM items WHERE parent_id = ?1))
                       AND NOT EXISTS (SELECT 1 FROM media_files f JOIN items x ON x.id = f.item_id
                            WHERE x.id = ?1 OR x.parent_id = ?1 OR x.parent_id IN (SELECT id FROM items WHERE parent_id = ?1))",
                )
                .bind(top)
                .bind(before)
                .bind(target)
                .execute(&state.db)
                .await?;
            }
        }
        sqlx::query("UPDATE link_libraries SET target_library_id = ? WHERE id = ?")
            .bind(target)
            .bind(library)
            .execute(&state.db)
            .await?;
        sqlx::query("UPDATE links SET stamp = NULL WHERE id = ?")
            .bind(id)
            .execute(&state.db)
            .await?;
        linked::sync(&state, id, true).await?;
    }
    Ok(Json(one(&state, id).await?))
}

/// Checks a link and copies its catalog again now.
#[utoipa::path(operation_id = "sync_link", post, path = "/linked-servers/{id}/sync", tag = "libraries",
    params(("id" = i64, Path, description = "Link id")),
    responses((status = 200, body = Link), (status = 404, body = crate::error::Problem)))]
pub async fn sync_link(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Link>, ApiError> {
    let link = one(&state, id).await?;
    linked::sync(&state, link.id, true).await?;
    Ok(Json(one(&state, id).await?))
}

/// Unlinks, both ways: the other server is told (when reachable), and its titles leave this one. People's
/// watch state stays.
#[utoipa::path(operation_id = "remove_link", delete, path = "/linked-servers/{id}", tag = "libraries",
    params(("id" = i64, Path, description = "Link id")),
    responses((status = 204, description = "Removed"), (status = 404, body = crate::error::Problem)))]
pub async fn remove_link(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    let link = linked::link(&state, id).await?.ok_or(ApiError::NotFound)?;
    linked::end(&state, link).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Relays a linked server's playback session files (its HLS playlists and segments, its file,
/// its subtitles) for apps that can't reach it: the session id is the authorization, as there.
pub async fn relay(
    State(state): State<AppState>,
    Path((id, path)): Path<(i64, String)>,
    RawQuery(query): RawQuery,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    if !path.starts_with("api/v1/playback/") || path.split('/').any(|p| p == ".." || p.is_empty()) {
        return Err(ApiError::NotFound);
    }
    let key: String =
        sqlx::query_scalar("SELECT server_key FROM links WHERE id = ? AND status != 'removed'")
            .bind(id)
            .fetch_optional(&state.db)
            .await?
            .ok_or(ApiError::NotFound)?;
    let uri = match query {
        Some(query) => format!("/{path}?{query}"),
        None => format!("/{path}"),
    };
    linked::relay(&state, &key, uri, &headers).await
}
