//! Accounts and sessions: password hashing, device tokens, access control, sign-in throttling.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use argon2::Argon2;
use argon2::password_hash::phc::PasswordHash;
use argon2::password_hash::{PasswordHasher, PasswordVerifier};
use axum::extract::{FromRequestParts, Request, State};
use axum::http::request::Parts;
use axum::http::{HeaderMap, header};
use axum::middleware::Next;
use axum::response::Response;
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::SqlitePool;
use utoipa::ToSchema;

use crate::AppState;
use crate::error::ApiError;

/// Name of the browser session cookie.
pub const COOKIE: &str = "lithium_session";
/// ISO-8601 UTC timestamp expression for SQLite.
pub const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%SZ', 'now')";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
pub enum Role {
    Owner,
    Admin,
    User,
}

/// Whether a person may ask for titles (Requests). Admins' requests are always added at once.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
pub enum RequestPermission {
    /// No requests.
    None,
    /// Requests wait for an admin.
    Allowed,
    /// Requests are accepted at once.
    Auto,
}

/// `local` accounts sign in here; `remote` accounts are people whose home is another server.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
pub enum UserKind {
    Local,
    Remote,
}

/// Which subtitles the player shows when a file opens.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
pub enum SubtitleMode {
    /// No subtitles.
    Off,
    /// Only forced subtitles (foreign dialogue, signs).
    Forced,
    /// Always, in `subtitle_language` when available.
    Always,
}

/// An account as returned by the API (to the account itself and admins).
#[derive(Debug, Clone, Serialize, ToSchema, sqlx::FromRow)]
pub struct User {
    pub id: i64,
    /// Global id of the person (UUID), the same on every server they use.
    pub uid: String,
    pub kind: UserKind,
    /// Remote accounts: the name of the person's home server.
    pub home_name: Option<String>,
    pub username: String,
    pub display_name: String,
    pub role: Role,
    /// Creation time (ISO 8601, UTC).
    pub created_at: String,
    /// UI preference: show paths, ids and expert settings.
    pub advanced: bool,
    /// UI preference: the setup checklist was hidden.
    pub setup_dismissed: bool,
    /// Others see this person's avatar on what they watched (Home → Top watched).
    pub share_activity: bool,
    /// Finished titles stay in their Later playlist (by default they leave it).
    pub keep_finished_in_later: bool,
    /// Optional contact email (not used to send mail yet).
    pub email: Option<String>,
    /// Preferred audio language (ISO 639-2, e.g. `fre`); null plays the file's default.
    pub audio_language: Option<String>,
    pub subtitle_mode: SubtitleMode,
    /// Preferred subtitle language (ISO 639-2) for `subtitle_mode` `always`.
    pub subtitle_language: Option<String>,
    /// Language they speak (`fr-FR`): what speech is recognized and spoken in. Null: the device's.
    pub spoken_language: Option<String>,
    /// Language of descriptions and metadata (`fr-FR`). Null: the device's.
    pub content_language: Option<String>,
    /// Whether opening this profile (or the holder, from one of their profiles) asks for a PIN.
    pub has_pin: bool,
    /// Profile photo URL; it changes whenever the photo does. Without a photo but with an email,
    /// it serves the email's Gravatar (404 when there is none). Null with neither.
    pub avatar_url: Option<String>,
    /// Kids profile: highest minimum age of movies and shows shown. Null for no limit.
    pub max_age: Option<i64>,
    /// Titles tagged with one of these are hidden from them.
    #[sqlx(default, json)]
    pub blocked_tags: Vec<String>,
    /// Only movies and shows tagged with one of these are shown to them; null shows everything.
    #[sqlx(default, json(nullable))]
    pub allowed_tags: Option<Vec<String>>,
    /// When they may watch (the server's local time); null for any time.
    #[sqlx(default, json(nullable))]
    pub schedule: Option<Vec<crate::parental::Window>>,
    /// Whether this person may ask for titles.
    pub requests: RequestPermission,
    /// Whether this person may download media (by default: local accounts yes, friends no).
    pub downloads: bool,
    /// Whether they can download now: their permission, and the server allows downloads.
    pub can_download: bool,
    /// Whether they may use the server's AI models (by default: local accounts yes, friends no).
    /// Without it, the assistant answers them only with a model of their own.
    pub server_ai: bool,
    /// A profile: the account it belongs to (its holder). Null for an account of its own.
    pub profile_of: Option<i64>,
}

/// Columns of [`User`], qualified and aliased so they work in `RETURNING` and in joins.
pub const USER_COLUMNS: &str = "users.id AS id, users.uid AS uid, users.kind AS kind,
    users.home_name AS home_name, users.username AS username, users.display_name AS display_name,
    users.role AS role, users.created_at AS created_at, users.advanced AS advanced,
    users.setup_dismissed AS setup_dismissed, users.share_activity AS share_activity,
    users.keep_finished_in_later AS keep_finished_in_later,
    users.email AS email,
    users.audio_language AS audio_language, users.subtitle_mode AS subtitle_mode,
    users.subtitle_language AS subtitle_language,
    users.spoken_language AS spoken_language, users.content_language AS content_language,
    users.pin_hash IS NOT NULL AS has_pin,
    users.max_age AS max_age, users.blocked_tags AS blocked_tags, users.allowed_tags AS allowed_tags,
    users.schedule AS schedule, users.requests AS requests,
    COALESCE(users.downloads, users.kind = 'local') AS downloads,
    (COALESCE(users.downloads, users.kind = 'local')
     AND EXISTS (SELECT 1 FROM settings WHERE key = 'media_downloads' AND value = 'true')) AS can_download,
    COALESCE(users.server_ai, users.kind = 'local') AS server_ai,
    COALESCE((SELECT '/api/v1/users/' || a.user_id || '/avatar?v=' || a.version
     FROM user_avatars a WHERE a.user_id = users.id),
     CASE WHEN users.email IS NOT NULL THEN '/api/v1/users/' || users.id || '/avatar?v=gravatar' END) AS avatar_url,
    users.profile_of AS profile_of";

/// The signed-in user of a request, set by [`require_auth`].
#[derive(Debug, Clone)]
pub struct CurrentUser {
    pub user: User,
    pub session_id: i64,
    /// An API token's scope; `None` for a device session (all of the person's rights).
    pub scope: Option<Scope>,
}

/// What an API token may do, on top of the person's own rights.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
pub enum Scope {
    /// Look only: GET requests (and the few POSTs that only read).
    Read,
    /// Read, plus everyday actions: playback, playlists, ratings, requests, casting, the apps.
    Control,
    /// Control, plus running the server: downloads, request decisions, jobs, scans, info
    /// refreshes and wanted (admins only, like the endpoints). Never settings, users or tokens.
    Manage,
    /// Everything the person may do.
    Full,
}

/// Writes that only read (they take a body too large for a query string).
const READ_POSTS: &[&str] = &[
    "/items/playable",
    "/items/presence",
    "/items/present",
    "/playlists/smart/preview",
    "/radio/next",
    // The assistant reads through tools with the caller's own token, and only proposes actions.
    "/assistant",
    "/assistant/recap",
];

/// Writes a `control` token may make, as `METHOD path` with `*` for one path segment.
const CONTROL_WRITES: &[&str] = &[
    "* /playlists",
    "* /playlists/*",
    "* /playlists/*/*",
    "* /playlists/*/*/*",
    "* /items/*/progress",
    "* /items/*/watched",
    "* /items/*/rating",
    "POST /items/*/playback",
    "POST /items/*/keep",
    "POST /items/warm",
    "POST /files/*/playback",
    "DELETE /playback/*",
    "* /cast/*/*",
    "* /cast/*/*/*",
    "PUT /cast/state",
    "POST /requests",
    "DELETE /requests/*",
    "POST /requests/*/seen",
    "POST /apps/*/command",
    // The assistant's confirmed change: the call it makes is checked again with the same token.
    "POST /assistant/apply",
];

/// Writes a `manage` token may make besides [`CONTROL_WRITES`].
const MANAGE_WRITES: &[&str] = &[
    "* /downloads",
    "* /downloads/*",
    "* /downloads/*/*",
    "POST /items/*/copy",
    "* /linked-copies/*",
    "* /linked-copies/*/*",
    "POST /requests/*/accept",
    "POST /requests/*/refuse",
    "POST /activity/*/*",
    "POST /libraries/*/scan",
    "POST /libraries/*/metadata/refresh",
    "POST /metadata/refresh",
    "* /wanted",
    "* /wanted/*",
    "* /wanted/*/*",
];

impl Scope {
    pub fn name(self) -> &'static str {
        match self {
            Self::Read => "read",
            Self::Control => "control",
            Self::Manage => "manage",
            Self::Full => "full",
        }
    }

    /// Whether this scope allows `method` on `path` (relative to `/api/v1`).
    pub fn allows(self, method: &axum::http::Method, path: &str) -> bool {
        use axum::http::Method;
        let reading = matches!(*method, Method::GET | Method::HEAD | Method::OPTIONS)
            || (*method == Method::POST && READ_POSTS.contains(&path));
        match self {
            Self::Full => true,
            Self::Read => reading,
            Self::Control => reading || any_rule(CONTROL_WRITES, method, path),
            Self::Manage => {
                reading
                    || any_rule(CONTROL_WRITES, method, path)
                    || any_rule(MANAGE_WRITES, method, path)
            }
        }
    }
}

/// Whether `method` on `path` only reads (a GET, or one of the POSTs that only read).
pub(crate) fn reads(method: &axum::http::Method, path: &str) -> bool {
    Scope::Read.allows(method, path)
}

/// Whether `method` on `path` is one of a person's everyday actions (what a `control` token may do).
pub(crate) fn everyday(method: &axum::http::Method, path: &str) -> bool {
    any_rule(CONTROL_WRITES, method, path)
}

pub(crate) fn any_rule(rules: &[&str], method: &axum::http::Method, path: &str) -> bool {
    rules.iter().any(|rule| {
        let (m, pattern) = rule.split_once(' ').expect("METHOD path");
        (m == "*" || m == method.as_str()) && path_matches(pattern, path)
    })
}

fn path_matches(pattern: &str, path: &str) -> bool {
    let (mut p, mut s) = (pattern.split('/'), path.split('/'));
    loop {
        match (p.next(), s.next()) {
            (None, None) => return true,
            (Some("*"), Some(seg)) if !seg.is_empty() => {}
            (Some(a), Some(b)) if a == b => {}
            _ => return false,
        }
    }
}

impl CurrentUser {
    pub fn is_admin(&self) -> bool {
        matches!(self.user.role, Role::Owner | Role::Admin)
    }

    pub fn require_admin(&self) -> Result<(), ApiError> {
        match self.user.role {
            Role::Owner | Role::Admin => Ok(()),
            Role::User => Err(ApiError::Rejected(
                axum::http::StatusCode::FORBIDDEN,
                ADMINS_ONLY.into(),
            )),
        }
    }
}

/// The refusal of an admin-only request: its own words, so the API's `x-admin` marks can be
/// checked against what the server does (tests/it/api.rs).
pub const ADMINS_ONLY: &str = "Only the server's owners and admins can do this";

/// The signed-in person, when they are an owner or an admin: an admin-only handler takes it first,
/// so anyone else is refused before the request is read any further.
pub struct Admin(pub CurrentUser);

impl<S: Send + Sync> FromRequestParts<S> for Admin {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, ApiError> {
        let current = CurrentUser::from_request_parts(parts, state).await?;
        current.require_admin()?;
        Ok(Self(current))
    }
}

impl<S: Send + Sync> FromRequestParts<S> for CurrentUser {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, _: &S) -> Result<Self, ApiError> {
        parts
            .extensions
            .get::<Self>()
            .cloned()
            .ok_or(ApiError::Unauthorized)
    }
}

// ---- Validation ----

pub fn validate_username(username: &str) -> Result<(), ApiError> {
    let valid = (1..=64).contains(&username.chars().count())
        && username
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
    if valid {
        Ok(())
    } else {
        Err(ApiError::BadRequest(
            "username must be 1 to 64 characters: letters, digits, '.', '_' or '-'".into(),
        ))
    }
}

pub fn validate_password(password: &str) -> Result<(), ApiError> {
    if (8..=1024).contains(&password.chars().count()) {
        Ok(())
    } else {
        Err(ApiError::BadRequest(
            "password must be 8 to 1024 characters".into(),
        ))
    }
}

/// Trims the display name and checks it is 1 to 100 characters.
pub fn validate_display_name(display_name: &str) -> Result<String, ApiError> {
    let trimmed = display_name.trim();
    if (1..=100).contains(&trimmed.chars().count()) {
        Ok(trimmed.to_owned())
    } else {
        Err(ApiError::BadRequest(
            "display_name must be 1 to 100 characters".into(),
        ))
    }
}

/// An email to store: `None` clears it. At most 254 characters, one `@`, no spaces, a dot
/// in the domain.
pub fn validate_email(email: &str) -> Result<Option<String>, ApiError> {
    let email = email.trim();
    if email.is_empty() {
        return Ok(None);
    }
    let valid = email.len() <= 254
        && !email.chars().any(char::is_whitespace)
        && email.split_once('@').is_some_and(|(local, domain)| {
            !local.is_empty()
                && !domain.contains('@')
                && domain.split('.').count() >= 2
                && domain.split('.').all(|part| !part.is_empty())
        });
    if valid {
        Ok(Some(email.to_owned()))
    } else {
        Err(ApiError::BadRequest(
            "email must look like name@example.com".into(),
        ))
    }
}

/// An ISO 639-2 language code to store (three lowercase letters); `None` clears it.
pub fn validate_language(code: &str) -> Result<Option<String>, ApiError> {
    let code = code.trim().to_ascii_lowercase();
    match code.len() {
        0 => Ok(None),
        3 if code.chars().all(|c| c.is_ascii_lowercase()) => Ok(Some(code)),
        _ => Err(ApiError::BadRequest(
            "languages are three-letter ISO 639-2 codes, like eng or fre".into(),
        )),
    }
}

/// A language tag like `en` or `en-US` (the region upper case); empty means none.
pub fn validate_locale(tag: &str) -> Result<Option<String>, ApiError> {
    let tag = tag.trim();
    if tag.is_empty() {
        return Ok(None);
    }
    let two = |s: &str, case: fn(&char) -> bool| s.len() == 2 && s.chars().all(|c| case(&c));
    let valid = match tag.split_once('-') {
        None => two(tag, char::is_ascii_lowercase),
        Some((lang, region)) => {
            two(lang, char::is_ascii_lowercase) && two(region, char::is_ascii_uppercase)
        }
    };
    if !valid {
        return Err(ApiError::BadRequest(
            "language must look like en or en-US".into(),
        ));
    }
    Ok(Some(tag.to_owned()))
}

// ---- Passwords ----

/// Hash compared against when the username does not exist, so timing does not reveal it.
static DUMMY_HASH: LazyLock<String> = LazyLock::new(|| {
    Argon2::default()
        .hash_password(b"lithium-dummy-password")
        .expect("argon2 hash")
        .to_string()
});

/// Argon2id hash (PHC string) of `password`.
pub async fn hash_password(password: String) -> Result<String, ApiError> {
    tokio::task::spawn_blocking(move || {
        Argon2::default()
            .hash_password(password.as_bytes())
            .map(|hash| hash.to_string())
            .map_err(|e| anyhow::anyhow!("password hashing failed: {e}"))
    })
    .await
    .map_err(anyhow::Error::from)?
    .map_err(ApiError::Internal)
}

/// Checks `password` against `hash`; a missing hash always fails (after the same work).
pub async fn verify_password(password: String, hash: Option<String>) -> bool {
    tokio::task::spawn_blocking(move || {
        let matches = {
            let hash = hash.as_deref().unwrap_or(&DUMMY_HASH);
            PasswordHash::new(hash).is_ok_and(|parsed| {
                Argon2::default()
                    .verify_password(password.as_bytes(), &parsed)
                    .is_ok()
            })
        };
        matches && hash.is_some()
    })
    .await
    .unwrap_or(false)
}

// ---- Tokens and sessions ----

/// A new random device token (`lit_` + 32 random bytes, base64url).
pub fn new_token() -> String {
    random_secret("lit_")
}

/// `prefix` + 32 random bytes, base64url.
pub fn random_secret(prefix: &str) -> String {
    format!(
        "{prefix}{}",
        URL_SAFE_NO_PAD.encode(rand::random::<[u8; 32]>())
    )
}

/// SHA-256 of a token, hex encoded. Tokens are random, so a fast hash is enough.
pub fn token_hash(token: &str) -> String {
    Sha256::digest(token.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// How long an unused session stays valid.
pub const SESSION_IDLE_DAYS: i64 = 90;

/// "Chrome on macOS", "Safari on iPhone", "Lithium app on tvOS", from a User-Agent header.
pub fn device_name_from_user_agent(ua: &str) -> Option<String> {
    let has = |needle: &str| ua.contains(needle);
    let client = if has("Lithium/") {
        Some("Lithium app")
    } else if has("Edg/") {
        Some("Edge")
    } else if has("OPR/") {
        Some("Opera")
    } else if has("Firefox/") || has("FxiOS/") {
        Some("Firefox")
    } else if has("Chrome/") || has("CriOS/") {
        Some("Chrome")
    } else if has("Safari/") && has("Version/") {
        Some("Safari")
    } else if ua.starts_with("curl/") {
        Some("curl")
    } else {
        None
    };
    let system = if has("AppleTV") || has("tvOS") {
        Some("tvOS")
    } else if has("iPhone") {
        Some("iPhone")
    } else if has("iPad") {
        Some("iPad")
    } else if has("Android") {
        Some(if has("TV") { "Android TV" } else { "Android" })
    } else if has("CrOS") {
        Some("ChromeOS")
    } else if has("Macintosh") || has("Mac OS X") {
        Some("macOS")
    } else if has("Windows") {
        Some("Windows")
    } else if has("Linux") {
        Some("Linux")
    } else {
        None
    };
    match (client, system) {
        (Some(client), Some(system)) => Some(format!("{client} on {system}")),
        (Some(client), None) => Some(client.to_owned()),
        (None, Some(system)) => Some(format!("Device on {system}")),
        (None, None) => None,
    }
}

/// When a session is over: a device session unused for [`SESSION_IDLE_DAYS`], or an API token
/// past its expiry.
fn expired_sql(alias: &str) -> String {
    format!(
        "(({alias}kind = 'device' AND {alias}last_used_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-{SESSION_IDLE_DAYS} days'))
          OR ({alias}expires_at IS NOT NULL AND {alias}expires_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now')))"
    )
}

/// Removes sessions that are over (see [`expired_sql`]).
pub async fn remove_expired_sessions(db: &SqlitePool) -> Result<u64, ApiError> {
    Ok(sqlx::query(sqlx::AssertSqlSafe(format!(
        "DELETE FROM sessions WHERE {}",
        expired_sql("")
    )))
    .execute(db)
    .await?
    .rows_affected())
}

/// Creates a session for `user_id` and returns its token.
pub async fn create_session(db: &SqlitePool, user_id: i64, name: &str) -> Result<String, ApiError> {
    let token = new_token();
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO sessions (user_id, name, token_hash, created_at, last_used_at)
         VALUES (?, ?, ?, {NOW}, {NOW})"
    )))
    .bind(user_id)
    .bind(name)
    .bind(token_hash(&token))
    .execute(db)
    .await?;
    Ok(token)
}

/// Creates an API token for `user_id`; `days` until it expires (`None`: never). Returns its id and token.
pub async fn create_api_token(
    db: &SqlitePool,
    user_id: i64,
    name: &str,
    scope: Scope,
    days: Option<u32>,
) -> Result<(i64, String), ApiError> {
    let token = new_token();
    let id = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO sessions (user_id, name, token_hash, created_at, last_used_at, kind, scope, expires_at)
         VALUES (?, ?, ?, {NOW}, {NOW}, 'api', ?,
                 CASE WHEN ? IS NULL THEN NULL ELSE strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '+' || ? || ' days') END)
         RETURNING id"
    )))
    .bind(user_id)
    .bind(name)
    .bind(token_hash(&token))
    .bind(scope)
    .bind(days)
    .bind(days)
    .fetch_one(db)
    .await?;
    Ok((id, token))
}

#[derive(sqlx::FromRow)]
struct SessionRow {
    session_id: i64,
    stale: bool,
    expired: bool,
    scope: Option<Scope>,
    #[sqlx(flatten)]
    user: User,
}

/// Resolves a token to its user; `None` when unknown or revoked.
pub async fn resolve_session(
    db: &SqlitePool,
    token: &str,
) -> Result<Option<CurrentUser>, ApiError> {
    let row: Option<SessionRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT s.id AS session_id,
                s.last_used_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-5 minutes') AS stale,
                {expired} AS expired,
                s.scope,
                {USER_COLUMNS}
         FROM sessions s JOIN users ON users.id = s.user_id
         WHERE s.token_hash = ?",
        expired = expired_sql("s.")
    )))
    .bind(token_hash(token))
    .fetch_optional(db)
    .await?;
    let Some(row) = row else { return Ok(None) };
    if row.expired {
        sqlx::query("DELETE FROM sessions WHERE id = ?")
            .bind(row.session_id)
            .execute(db)
            .await?;
        return Ok(None);
    }
    if row.stale {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE sessions SET last_used_at = {NOW} WHERE id = ?"
        )))
        .bind(row.session_id)
        .execute(db)
        .await?;
    }
    Ok(Some(CurrentUser {
        user: row.user,
        session_id: row.session_id,
        scope: row.scope,
    }))
}

/// Whether a session still works: not signed out, revoked nor expired. A database error isn't a no.
pub async fn session_lives(db: &SqlitePool, session_id: i64) -> bool {
    sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(format!(
        "SELECT 1 FROM sessions WHERE id = ? AND NOT ({})",
        expired_sql("")
    )))
    .bind(session_id)
    .fetch_optional(db)
    .await
    .map_or(true, |found| found.is_some())
}

/// WebSocket subprotocol prefix carrying a token: browsers can't set headers on a WebSocket,
/// so apps on another origin offer `bearer.<token>` (and `lithium`, which the server picks).
pub const WS_TOKEN_PROTOCOL: &str = "bearer.";

/// The request's token: `Authorization: Bearer` first, then a WebSocket subprotocol, then the session cookie.
pub fn request_token(headers: &HeaderMap) -> Option<&str> {
    let bearer = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "));
    let protocol = || {
        headers
            .get_all(header::SEC_WEBSOCKET_PROTOCOL)
            .iter()
            .filter_map(|value| value.to_str().ok())
            .flat_map(|value| value.split(','))
            .find_map(|protocol| protocol.trim().strip_prefix(WS_TOKEN_PROTOCOL))
    };
    bearer.or_else(protocol).or_else(|| {
        headers
            .get_all(header::COOKIE)
            .iter()
            .filter_map(|value| value.to_str().ok())
            .flat_map(|value| value.split(';'))
            .find_map(|pair| pair.trim().strip_prefix(COOKIE)?.strip_prefix('='))
    })
}

/// `Set-Cookie` value carrying a session token.
pub fn session_cookie(token: &str) -> String {
    format!("{COOKIE}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000")
}

/// `Set-Cookie` value that removes the session cookie.
pub fn clear_cookie() -> String {
    format!("{COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0")
}

/// Middleware: rejects requests without a valid session, else exposes [`CurrentUser`].
pub async fn require_auth(
    State(state): State<AppState>,
    mut request: Request,
    next: Next,
) -> Result<Response, ApiError> {
    let token = request_token(request.headers()).ok_or(ApiError::Unauthorized)?;
    let user = resolve_session(&state.db, token)
        .await?
        .ok_or(ApiError::Unauthorized)?;
    if let Some(scope) = user.scope {
        // `/mcp` checks each call it makes; everything else is checked here, once for REST and MCP.
        // Inside the API's nested router the path is already without `/api/v1`.
        let path = request.uri().path();
        let api = path.strip_prefix(crate::api::PREFIX).unwrap_or(path);
        if path != "/mcp" && !scope.allows(request.method(), api) {
            return Err(ApiError::Rejected(
                axum::http::StatusCode::FORBIDDEN,
                format!(
                    "this API token's {} scope doesn't allow {} {path}",
                    scope.name(),
                    request.method()
                ),
            ));
        }
    }
    // The Activity log: the calls it keeps, by whom, and what they acted on (named before the call).
    let route = request
        .extensions()
        .get::<axum::extract::MatchedPath>()
        .map(|m| {
            m.as_str()
                .strip_prefix(crate::api::PREFIX)
                .unwrap_or(m.as_str())
                .to_owned()
        });
    let action = route.and_then(|route| crate::audit::find(request.method().as_str(), &route));
    let path = request.uri().path();
    let path = path
        .strip_prefix(crate::api::PREFIX)
        .unwrap_or(path)
        .to_owned();
    let target = match action {
        Some(action) => action.target(&state.db, &path).await,
        None => None,
    };
    let who = (user.user.id, user.user.username.clone());
    request.extensions_mut().insert(user);
    let response = next.run(request).await;
    if let Some(action) = action.filter(|_| response.status().is_success()) {
        action.record(&state.db, who, target.as_deref()).await;
    }
    Ok(response)
}

// ---- Sign-in throttling ----

const MAX_FAILURES: u32 = 10;
const FAILURE_WINDOW: Duration = Duration::from_secs(15 * 60);

/// Counts failed sign-ins per username (lowercase) in a fixed window.
#[derive(Clone, Default)]
pub struct LoginThrottle(Arc<Mutex<HashMap<String, (u32, Instant)>>>);

impl LoginThrottle {
    /// Errors with 429 when `username` has too many recent failures.
    pub fn check(&self, username: &str) -> Result<(), ApiError> {
        let mut failures = self.0.lock().expect("throttle lock");
        failures.retain(|_, (_, start)| start.elapsed() < FAILURE_WINDOW);
        match failures.get(&username.to_lowercase()) {
            Some((count, start)) if *count >= MAX_FAILURES => Err(ApiError::TooManyRequests {
                retry_after: (FAILURE_WINDOW - start.elapsed()).as_secs().max(1),
            }),
            _ => Ok(()),
        }
    }

    pub fn failed(&self, username: &str) {
        let mut failures = self.0.lock().expect("throttle lock");
        let entry = failures
            .entry(username.to_lowercase())
            .or_insert((0, Instant::now()));
        entry.0 += 1;
    }

    pub fn succeeded(&self, username: &str) {
        self.0
            .lock()
            .expect("throttle lock")
            .remove(&username.to_lowercase());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scopes_allow_what_they_say() {
        use axum::http::Method;
        let (get, post, delete) = (Method::GET, Method::POST, Method::DELETE);
        assert!(Scope::Read.allows(&get, "/libraries"));
        assert!(Scope::Read.allows(&post, "/items/presence"));
        assert!(!Scope::Read.allows(&post, "/playlists"));

        assert!(Scope::Control.allows(&post, "/playlists"));
        assert!(Scope::Control.allows(&post, "/playlists/4/items"));
        assert!(Scope::Control.allows(&Method::PUT, "/items/12/progress"));
        assert!(Scope::Control.allows(&post, "/apps/3/command"));
        assert!(Scope::Control.allows(&post, "/requests"));
        assert!(!Scope::Control.allows(&post, "/requests/3/accept"));
        assert!(!Scope::Control.allows(&post, "/libraries/1/scan"));
        assert!(!Scope::Control.allows(&delete, "/users/2"));
        assert!(!Scope::Control.allows(&post, "/me/tokens"));
        // `*` is one whole segment, never empty or several.
        assert!(!Scope::Control.allows(&Method::PUT, "/items//progress"));
        assert!(!Scope::Control.allows(&Method::PUT, "/items/1/2/progress"));

        assert!(Scope::Full.allows(&delete, "/users/2"));

        assert!(Scope::Manage.allows(&post, "/apps/3/command"));
        assert!(Scope::Manage.allows(&post, "/downloads/7/pause"));
        assert!(Scope::Manage.allows(&post, "/downloads/pause-all"));
        assert!(Scope::Manage.allows(&delete, "/downloads/7"));
        assert!(Scope::Manage.allows(&Method::PUT, "/downloads/7/position"));
        assert!(Scope::Manage.allows(&post, "/requests/3/accept"));
        assert!(Scope::Manage.allows(&post, "/requests/3/refuse"));
        assert!(Scope::Manage.allows(&post, "/activity/scan/cancel"));
        assert!(Scope::Manage.allows(&post, "/libraries/1/scan"));
        assert!(Scope::Manage.allows(&post, "/libraries/1/metadata/refresh"));
        assert!(Scope::Manage.allows(&post, "/metadata/refresh"));
        assert!(Scope::Manage.allows(&post, "/wanted"));
        assert!(!Scope::Manage.allows(&Method::PUT, "/settings/general"));
        assert!(!Scope::Manage.allows(&delete, "/libraries/1"));
        assert!(!Scope::Manage.allows(&delete, "/users/2"));
        assert!(!Scope::Manage.allows(&post, "/me/tokens"));
    }

    #[tokio::test]
    async fn password_round_trip() {
        let hash = hash_password("correct horse".into()).await.unwrap();
        assert!(hash.starts_with("$argon2id$"));
        assert!(verify_password("correct horse".into(), Some(hash.clone())).await);
        assert!(!verify_password("wrong horse".into(), Some(hash)).await);
    }

    #[tokio::test]
    async fn missing_hash_never_verifies() {
        assert!(!verify_password("lithium-dummy-password".into(), None).await);
    }

    #[test]
    fn tokens_are_random_and_prefixed() {
        let (a, b) = (new_token(), new_token());
        assert!(a.starts_with("lit_"));
        assert_eq!(a.len(), 4 + 43);
        assert_ne!(a, b);
        assert_eq!(token_hash(&a).len(), 64);
        assert_eq!(token_hash(&a), token_hash(&a));
    }

    #[test]
    fn username_rules() {
        for ok in ["a", "alice", "Alice.B_2-x", &"x".repeat(64)] {
            assert!(validate_username(ok).is_ok(), "{ok}");
        }
        for bad in ["", "al ice", "émile", "a/b", &"x".repeat(65)] {
            assert!(validate_username(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn email_and_language_rules() {
        assert_eq!(validate_email("  ").unwrap(), None);
        assert_eq!(
            validate_email(" a@b.ch ").unwrap().as_deref(),
            Some("a@b.ch")
        );
        for bad in [
            "a",
            "a@b",
            "@b.ch",
            "a@@b.ch",
            "a b@c.ch",
            "a@b..ch",
            "a@.ch",
            &format!("{}@b.ch", "x".repeat(250)),
        ] {
            assert!(validate_email(bad).is_err(), "{bad}");
        }
        assert_eq!(validate_locale(" ").unwrap(), None);
        assert_eq!(validate_locale("fr-FR").unwrap().as_deref(), Some("fr-FR"));
        assert_eq!(validate_locale("de").unwrap().as_deref(), Some("de"));
        for bad in ["fr_FR", "FR-fr", "fra", "fr-FRA", "f"] {
            assert!(validate_locale(bad).is_err(), "{bad}");
        }
        assert_eq!(validate_language("").unwrap(), None);
        assert_eq!(validate_language("FRE").unwrap().as_deref(), Some("fre"));
        for bad in ["fr", "fren", "f1e"] {
            assert!(validate_language(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn password_and_display_name_rules() {
        assert!(validate_password("1234567").is_err());
        assert!(validate_password("12345678").is_ok());
        assert!(validate_password(&"x".repeat(1025)).is_err());
        assert_eq!(validate_display_name("  Alice  ").unwrap(), "Alice");
        assert!(validate_display_name("   ").is_err());
    }

    #[test]
    fn device_names_from_user_agents() {
        for (ua, name) in [
            (
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                Some("Chrome on macOS"),
            ),
            (
                "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
                Some("Safari on iPhone"),
            ),
            (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
                Some("Edge on Windows"),
            ),
            (
                "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
                Some("Firefox on Linux"),
            ),
            (
                "Lithium/0.1 (AppleTV; tvOS 18.1)",
                Some("Lithium app on tvOS"),
            ),
            ("curl/8.7.1", Some("curl")),
            ("something", None),
        ] {
            assert_eq!(device_name_from_user_agent(ua).as_deref(), name, "{ua}");
        }
    }

    #[test]
    fn token_from_bearer_or_cookie() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::COOKIE,
            "theme=dark; lithium_session=lit_c".parse().unwrap(),
        );
        assert_eq!(request_token(&headers), Some("lit_c"));
        headers.insert(
            header::SEC_WEBSOCKET_PROTOCOL,
            "lithium, bearer.lit_w".parse().unwrap(),
        );
        assert_eq!(request_token(&headers), Some("lit_w"));
        headers.insert(header::AUTHORIZATION, "Bearer lit_b".parse().unwrap());
        assert_eq!(request_token(&headers), Some("lit_b"));
        assert_eq!(request_token(&HeaderMap::new()), None);
    }

    #[test]
    fn throttle_blocks_after_ten_failures_and_resets_on_success() {
        let throttle = LoginThrottle::default();
        for _ in 0..9 {
            throttle.failed("Alice");
        }
        assert!(throttle.check("alice").is_ok());
        throttle.failed("alice");
        assert!(matches!(
            throttle.check("ALICE"),
            Err(ApiError::TooManyRequests { .. })
        ));
        throttle.succeeded("alice");
        assert!(throttle.check("alice").is_ok());
    }
}
