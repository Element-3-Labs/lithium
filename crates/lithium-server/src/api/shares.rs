//! Network shares (admins): the server's list of SMB shares, with their sign-in, that library
//! folders use. Passwords are write-only.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{CurrentUser, NOW};
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};
use crate::share::{Addr, Credentials, Health, Shares, TEST_TIMEOUT, reason};

/// A network share; its password is never returned.
#[derive(Debug, Serialize, ToSchema)]
pub struct NetworkShare {
    pub id: i64,
    pub name: String,
    /// `smb://host[:port]/share`
    pub url: String,
    pub username: String,
    pub domain: String,
    pub password_set: bool,
    /// Library folders on this share.
    pub folders: Vec<String>,
    pub status: ShareStatus,
}

/// A share's connection as the server last saw it (since it started): from real use and checks.
#[derive(Debug, Serialize, ToSchema)]
pub struct ShareStatus {
    /// `online`, `offline`, `unknown` (not used since the server started) or `checking`.
    pub state: String,
    /// When it last answered (online) or failed (offline), in seconds since 1970.
    pub checked_at: Option<i64>,
    /// Why it can't be reached, when offline.
    pub error: Option<String>,
}

fn status_of(health: &Health) -> ShareStatus {
    let seconds = |t: &std::time::SystemTime| {
        t.duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_secs() as i64)
    };
    let state = health.state();
    let (checked_at, error) = match (state, &health.failed) {
        ("offline", Some((at, why))) => (Some(seconds(at)), Some(why.clone())),
        _ => (health.answered_at.as_ref().map(seconds), None),
    };
    ShareStatus {
        state: state.into(),
        checked_at,
        error,
    }
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ShareInput {
    /// Defaults to `host/share`.
    pub name: Option<String>,
    /// `smb://host[:port]/share`
    pub url: Option<String>,
    pub username: Option<String>,
    /// Write-only; leaving it out keeps the stored one, an empty string removes it.
    pub password: Option<String>,
    pub domain: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ShareTestInput {
    /// A stored share whose password is used when `password` is left out.
    pub id: Option<i64>,
    /// `smb://host[:port]/share[/path]`, or `smb://host[:port]` to list the server's shares.
    pub url: String,
    pub username: Option<String>,
    pub password: Option<String>,
    pub domain: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ShareTest {
    pub ok: bool,
    /// Entries at the folder's root.
    pub entries: Option<usize>,
    /// The server's shares, when the address named none.
    pub shares: Vec<String>,
    /// Why it couldn't be reached, in plain words.
    pub reason: Option<String>,
}

#[derive(Debug, Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct FoldersQuery {
    /// A folder inside the share (`Movies/2024`), or its full address; the root when left out.
    pub path: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ShareFolder {
    pub name: String,
    /// `smb://host/share/path`
    pub path: String,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ShareFolders {
    /// `smb://host/share/path`
    pub path: String,
    /// None at the share's root.
    pub parent: Option<String>,
    pub folders: Vec<ShareFolder>,
}

type Row = (i64, String, String, i64, String, String, String, bool);

fn addr_of(row: &Row) -> Addr {
    Addr {
        host: row.2.clone(),
        port: row.3 as u16,
        share: row.4.clone(),
        path: String::new(),
    }
}

/// Library folders whose path is on `root`.
async fn folders_on(state: &AppState, root: &str) -> Result<Vec<String>, ApiError> {
    let all: Vec<String> = sqlx::query_scalar("SELECT path FROM library_folders ORDER BY path")
        .fetch_all(&state.db)
        .await?;
    Ok(all.into_iter().filter(|p| on_root(p, root)).collect())
}

fn on_root(path: &str, root: &str) -> bool {
    Addr::parse(path).is_some_and(|a| a.root().eq_ignore_ascii_case(root))
}

async fn rows(state: &AppState, id: Option<i64>) -> Result<Vec<Row>, ApiError> {
    Ok(sqlx::query_as(
        "SELECT id, name, host, port, share, username, domain, secret IS NOT NULL FROM network_shares
         WHERE ?1 IS NULL OR id = ?1 ORDER BY name",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?)
}

async fn view(state: &AppState, row: Row) -> Result<NetworkShare, ApiError> {
    let url = addr_of(&row).to_string();
    Ok(NetworkShare {
        folders: folders_on(state, &url).await?,
        id: row.0,
        name: row.1,
        url,
        username: row.5,
        domain: row.6,
        password_set: row.7,
        status: status_of(&state.shares.health(row.0)),
    })
}

/// Signs in to share `id` and lists its root, recording the outcome as its status.
pub async fn check_share(state: &AppState, id: i64) -> Result<(), ApiError> {
    let row = find(state, id).await?;
    let credentials = Credentials {
        username: row.5.clone(),
        password: stored_password(state, id).await?,
        domain: row.6.clone(),
    };
    state.shares.mark(id, |h| h.checking = true);
    let outcome = try_share(&addr_of(&row), &credentials).await;
    state.shares.mark(id, |h| {
        h.checking = false;
        match outcome {
            Ok(_) => h.answered_at = Some(std::time::SystemTime::now()),
            Err(why) => h.failed = Some((std::time::SystemTime::now(), why)),
        }
    });
    Ok(())
}

/// Checks every share once, in the background (at start).
pub fn check_all(state: AppState) {
    tokio::spawn(async move {
        let Ok(ids) = sqlx::query_scalar::<_, i64>("SELECT id FROM network_shares")
            .fetch_all(&state.db)
            .await
        else {
            return;
        };
        for id in ids {
            if let Err(e) = check_share(&state, id).await {
                tracing::warn!(share = id, error = ?e, "share not checked");
            }
        }
    });
}

async fn find(state: &AppState, id: i64) -> Result<Row, ApiError> {
    rows(state, Some(id)).await?.pop().ok_or(ApiError::NotFound)
}

/// A share's address, refused unless it names a host and a share (and no folder in it).
fn share_url(url: &str) -> Result<Addr, ApiError> {
    match Addr::parse(url) {
        Some(addr) if addr.path.is_empty() => Ok(addr),
        Some(addr) => Err(ApiError::BadRequest(format!(
            "{url} names a folder: give the share itself, {}; folders are picked per library",
            addr.root()
        ))),
        None => Err(ApiError::BadRequest(format!(
            "{url} isn't a share address like smb://nas.local/media"
        ))),
    }
}

fn check_text(name: &str, value: &Option<String>) -> Result<(), ApiError> {
    if let Some(value) = value
        && (value.chars().count() > 256 || value.contains(['\r', '\n', '\0']))
    {
        return Err(ApiError::BadRequest(format!(
            "{name} must be one line of at most 256 characters"
        )));
    }
    Ok(())
}

/// Signs in to `addr` and lists its root, within [`TEST_TIMEOUT`].
async fn try_share(addr: &Addr, credentials: &Credentials) -> Result<usize, String> {
    let attempt = async {
        let (mut client, mut tree) = Shares::connect(addr, credentials).await?;
        client
            .list_directory(&mut tree, &addr.path)
            .await
            .map(|entries| {
                entries
                    .iter()
                    .filter(|e| e.name != "." && e.name != "..")
                    .count()
            })
            .map_err(crate::share::io_error)
    };
    match tokio::time::timeout(TEST_TIMEOUT, attempt).await {
        Ok(Ok(entries)) => Ok(entries),
        Ok(Err(e)) => Err(reason(&e)),
        Err(_) => Err("it didn't answer in time".into()),
    }
}

/// The stored password of share `id`, for a request that left it out.
async fn stored_password(state: &AppState, id: i64) -> Result<String, ApiError> {
    let secret: Option<Option<String>> =
        sqlx::query_scalar("SELECT secret FROM network_shares WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await?;
    match secret.ok_or(ApiError::NotFound)? {
        Some(secret) => state
            .shares
            .secrets
            .open(&secret)
            .map_err(|e| ApiError::BadRequest(e.to_string())),
        None => Ok(String::new()),
    }
}

/// Checks a share now (signs in and lists its root) and returns it with its new status.
#[utoipa::path(operation_id = "check_network_share", post, path = "/network-shares/{id}/check", tag = "libraries",
    params(("id" = i64, Path, description = "Share id")),
    responses((status = 200, body = NetworkShare), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn check(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<NetworkShare>, ApiError> {
    current.require_admin()?;
    check_share(&state, id).await?;
    Ok(Json(view(&state, find(&state, id).await?).await?))
}

/// All network shares.
#[utoipa::path(operation_id = "list_network_shares", get, path = "/network-shares", tag = "libraries",
    responses((status = 200, body = Vec<NetworkShare>), (status = 403, body = crate::error::Problem)))]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<NetworkShare>>, ApiError> {
    current.require_admin()?;
    let mut out = Vec::new();
    for row in rows(&state, None).await? {
        out.push(view(&state, row).await?);
    }
    Ok(Json(out))
}

/// Adds a share once the server could sign in to it.
#[utoipa::path(operation_id = "create_network_share", post, path = "/network-shares", tag = "libraries", request_body = ShareInput,
    responses((status = 201, body = NetworkShare), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem),
        (status = 409, description = "That share is already in the list", body = crate::error::Problem)))]
pub async fn create(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(input): ApiJson<ShareInput>,
) -> Result<(StatusCode, Json<NetworkShare>), ApiError> {
    current.require_admin()?;
    for (name, value) in [
        ("name", &input.name),
        ("username", &input.username),
        ("password", &input.password),
        ("domain", &input.domain),
    ] {
        check_text(name, value)?;
    }
    let addr = share_url(
        input
            .url
            .as_deref()
            .ok_or_else(|| ApiError::BadRequest("url is required".into()))?,
    )?;
    let credentials = Credentials {
        username: input.username.clone().unwrap_or_default().trim().to_owned(),
        password: input.password.clone().unwrap_or_default(),
        domain: input.domain.clone().unwrap_or_default().trim().to_owned(),
    };
    try_share(&addr, &credentials)
        .await
        .map_err(|why| ApiError::BadRequest(format!("{addr} can't be used: {why}")))?;
    let secret = match credentials.password.as_str() {
        "" => None,
        password => Some(
            state
                .shares
                .secrets
                .seal(password)
                .map_err(anyhow::Error::from)?,
        ),
    };
    let name = input
        .name
        .as_deref()
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .map_or_else(|| format!("{}/{}", addr.host, addr.share), str::to_owned);
    let id: i64 = sqlx::query_scalar(&format!(
        "INSERT INTO network_shares (name, host, port, share, username, domain, secret, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, {NOW})
         ON CONFLICT DO NOTHING RETURNING id"
    ))
    .bind(&name)
    .bind(&addr.host)
    .bind(addr.port)
    .bind(&addr.share)
    .bind(&credentials.username)
    .bind(&credentials.domain)
    .bind(secret)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| ApiError::Conflict(format!("{addr} is already in the list")))?;
    // It was just signed in to.
    state
        .shares
        .mark(id, |h| h.answered_at = Some(std::time::SystemTime::now()));
    Ok((
        StatusCode::CREATED,
        Json(view(&state, find(&state, id).await?).await?),
    ))
}

/// Changes a share. New sign-in details are checked first, and every library on the share
/// reconnects with them; a new address moves its library folders along.
#[utoipa::path(operation_id = "update_network_share", patch, path = "/network-shares/{id}", tag = "libraries",
    params(("id" = i64, Path, description = "Share id")), request_body = ShareInput,
    responses((status = 200, body = NetworkShare), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem), (status = 409, body = crate::error::Problem)))]
pub async fn update(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(input): ApiJson<ShareInput>,
) -> Result<Json<NetworkShare>, ApiError> {
    current.require_admin()?;
    for (name, value) in [
        ("name", &input.name),
        ("username", &input.username),
        ("password", &input.password),
        ("domain", &input.domain),
    ] {
        check_text(name, value)?;
    }
    let row = find(&state, id).await?;
    let old = addr_of(&row);
    let addr = match &input.url {
        Some(url) => share_url(url)?,
        None => old.clone(),
    };
    let credentials = Credentials {
        username: input
            .username
            .clone()
            .map_or(row.5.clone(), |u| u.trim().to_owned()),
        password: match &input.password {
            Some(password) => password.clone(),
            None => stored_password(&state, id).await?,
        },
        domain: input
            .domain
            .clone()
            .map_or(row.6.clone(), |d| d.trim().to_owned()),
    };
    let signs_in_again = input.url.is_some()
        || input.username.is_some()
        || input.password.is_some()
        || input.domain.is_some();
    if signs_in_again {
        try_share(&addr, &credentials)
            .await
            .map_err(|why| ApiError::BadRequest(format!("{addr} can't be used: {why}")))?;
    }
    let secret = match &input.password {
        Some(password) if !password.is_empty() => Some(Some(
            state
                .shares
                .secrets
                .seal(password)
                .map_err(anyhow::Error::from)?,
        )),
        Some(_) => Some(None),
        None => None,
    };
    let moved = addr.root() != old.root();
    let folders = folders_on(&state, &old.root()).await?;
    let mut tx = crate::db::begin_write(&state.db).await?;
    let updated = sqlx::query(
        "UPDATE network_shares SET name = coalesce(?1, name), host = ?2, port = ?3, share = ?4, username = ?5, domain = ?6,
            secret = CASE WHEN ?7 THEN ?8 ELSE secret END
         WHERE id = ?9",
    )
    .bind(input.name.as_deref().map(str::trim).filter(|n| !n.is_empty()))
    .bind(&addr.host)
    .bind(addr.port)
    .bind(&addr.share)
    .bind(&credentials.username)
    .bind(&credentials.domain)
    .bind(secret.is_some())
    .bind(secret.flatten())
    .bind(id)
    .execute(&mut *tx)
    .await;
    if let Err(sqlx::Error::Database(e)) = &updated
        && e.is_unique_violation()
    {
        return Err(ApiError::Conflict(format!("{addr} is already in the list")));
    }
    updated?;
    if moved {
        for folder in &folders {
            let inside = Addr::parse(folder).map(|f| f.path).unwrap_or_default();
            let to = addr.at(&inside).to_string();
            crate::library::move_folder(&mut tx, folder, &to).await?;
        }
    }
    tx.commit().await?;
    state.shares.forget(id).await;
    if signs_in_again && !folders.is_empty() {
        state.scanner.retry_offline();
        if let Err(e) = state.scanner.refresh_watchers().await {
            tracing::warn!(error = format!("{e:#}"), "cannot refresh folder watchers");
        }
        let libraries: Vec<i64> =
            sqlx::query_scalar("SELECT DISTINCT library_id FROM library_folders")
                .fetch_all(&state.db)
                .await?;
        for library in libraries {
            state.scanner.request(library);
        }
    }
    Ok(Json(view(&state, find(&state, id).await?).await?))
}

/// Removes a share no library uses.
#[utoipa::path(operation_id = "delete_network_share", delete, path = "/network-shares/{id}", tag = "libraries",
    params(("id" = i64, Path, description = "Share id")),
    responses((status = 204), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem),
        (status = 409, description = "Libraries still use it", body = crate::error::Problem)))]
pub async fn delete(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    current.require_admin()?;
    let row = find(&state, id).await?;
    let folders = folders_on(&state, &addr_of(&row).root()).await?;
    if !folders.is_empty() {
        return Err(ApiError::Conflict(format!(
            "libraries still use this share ({}); change or remove those folders first",
            folders.join(", ")
        )));
    }
    sqlx::query("DELETE FROM network_shares WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    state.shares.forget(id).await;
    Ok(StatusCode::NO_CONTENT)
}

/// Tries a share (or a folder in it) with the given sign-in, or a stored share's; stores nothing.
/// An address with no share lists the server's shares.
#[utoipa::path(operation_id = "test_network_share", post, path = "/network-shares/test", tag = "libraries", request_body = ShareTestInput,
    responses((status = 200, body = ShareTest), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn test(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(input): ApiJson<ShareTestInput>,
) -> Result<Json<ShareTest>, ApiError> {
    current.require_admin()?;
    for (name, value) in [
        ("username", &input.username),
        ("password", &input.password),
        ("domain", &input.domain),
    ] {
        check_text(name, value)?;
    }
    let stored = match input.id {
        Some(id) => Some(find(&state, id).await?),
        None => None,
    };
    let credentials = Credentials {
        username: input
            .username
            .clone()
            .or_else(|| stored.as_ref().map(|r| r.5.clone()))
            .unwrap_or_default(),
        password: match (&input.password, input.id) {
            (Some(password), _) => password.clone(),
            (None, Some(id)) => stored_password(&state, id).await?,
            (None, None) => String::new(),
        },
        domain: input
            .domain
            .clone()
            .or_else(|| stored.as_ref().map(|r| r.6.clone()))
            .unwrap_or_default(),
    };
    let failed = |reason: String| ShareTest {
        ok: false,
        entries: None,
        shares: Vec::new(),
        reason: Some(reason),
    };
    if let Some(addr) = Addr::parse(&input.url) {
        return Ok(Json(match try_share(&addr, &credentials).await {
            Ok(entries) => ShareTest {
                ok: true,
                entries: Some(entries),
                shares: Vec::new(),
                reason: None,
            },
            Err(why) => failed(why),
        }));
    }
    // A server alone: its shares.
    let server = Addr::parse(&format!("{}/x", input.url.trim().trim_end_matches('/')))
        .filter(|a| a.share == "x" && a.path.is_empty())
        .ok_or_else(|| {
            ApiError::BadRequest(format!(
                "{} isn't an address like smb://nas.local/media",
                input.url
            ))
        })?;
    let listed = tokio::time::timeout(
        TEST_TIMEOUT,
        Shares::list_shares(&server.host, server.port, &credentials),
    )
    .await;
    Ok(Json(match listed {
        Ok(Ok(shares)) => ShareTest {
            ok: true,
            entries: None,
            shares,
            reason: None,
        },
        Ok(Err(e)) => failed(reason(&e)),
        Err(_) => failed("it didn't answer in time".into()),
    }))
}

/// The subfolders of a folder in a stored share, for picking a library folder.
#[utoipa::path(operation_id = "network_share_folders", get, path = "/network-shares/{id}/folders", tag = "libraries",
    params(("id" = i64, Path, description = "Share id"), FoldersQuery),
    responses((status = 200, body = ShareFolders), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem)))]
pub async fn folders(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiQuery(query): ApiQuery<FoldersQuery>,
) -> Result<Json<ShareFolders>, ApiError> {
    current.require_admin()?;
    let root = addr_of(&find(&state, id).await?);
    let inside = query.path.unwrap_or_default();
    // A path inside the share, or a full address on it (as listings give them).
    let here = if crate::share::is_share(&inside) {
        Addr::parse(&inside).filter(|a| a.root().eq_ignore_ascii_case(&root.root()))
    } else {
        Addr::parse(&format!("{}/{}", root.root(), inside.trim_matches('/')))
    }
    .ok_or_else(|| ApiError::BadRequest(format!("{inside} isn't a folder in this share")))?;
    let path = here.to_string();
    let entries = tokio::time::timeout(TEST_TIMEOUT, state.shares.list(&path))
        .await
        .map_err(|_| ApiError::BadRequest(format!("{path} didn't answer in time")))?
        .map_err(|e| ApiError::BadRequest(format!("{path} can't be listed: {}", reason(&e))))?;
    let mut folders: Vec<ShareFolder> = entries
        .into_iter()
        .filter(|(name, meta)| meta.is_dir && !name.starts_with('.'))
        .map(|(name, _)| ShareFolder {
            path: format!("{path}/{name}"),
            name,
        })
        .collect();
    folders.sort_by_key(|f| f.name.to_lowercase());
    let parent = (!here.path.is_empty()).then(|| crate::share::parent(&path));
    Ok(Json(ShareFolders {
        path,
        parent,
        folders,
    }))
}

#[cfg(test)]
mod tests {
    #[test]
    fn folders_belong_to_their_share() {
        assert!(super::on_root("smb://nas/Media/Movies", "smb://nas/Media"));
        assert!(super::on_root("smb://NAS/media", "smb://nas/Media"));
        assert!(!super::on_root("smb://nas/Media2/x", "smb://nas/Media"));
        assert!(!super::on_root("/Volumes/Media", "smb://nas/Media"));
        assert!(super::share_url("smb://nas/Media/Movies").is_err());
        assert!(super::share_url("smb://nas").is_err());
        assert_eq!(
            super::share_url("smb://nas:445/Media/")
                .unwrap()
                .to_string(),
            "smb://nas/Media"
        );
    }
}
