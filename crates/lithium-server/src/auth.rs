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
    /// Whether a PIN is set for switching to this profile on shared devices.
    pub has_pin: bool,
    /// Profile photo URL; it changes whenever the photo does. Without a photo but with an email,
    /// it serves the email's Gravatar (404 when there is none). Null with neither.
    pub avatar_url: Option<String>,
    /// Kids profile: highest minimum age of movies and shows shown. Null for no limit.
    pub max_age: Option<i64>,
    /// Whether this person may ask for titles.
    pub requests: RequestPermission,
    /// Whether this person may download media (by default: local accounts yes, friends no).
    pub downloads: bool,
    /// Whether they can download now: their permission, and the server allows downloads.
    pub can_download: bool,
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
    users.max_age AS max_age, users.requests AS requests,
    COALESCE(users.downloads, users.kind = 'local') AS downloads,
    (COALESCE(users.downloads, users.kind = 'local')
     AND EXISTS (SELECT 1 FROM settings WHERE key = 'media_downloads' AND value = 'true')) AS can_download,
    COALESCE((SELECT '/api/v1/users/' || a.user_id || '/avatar?v=' || a.version
     FROM user_avatars a WHERE a.user_id = users.id),
     CASE WHEN users.email IS NOT NULL THEN '/api/v1/users/' || users.id || '/avatar?v=gravatar' END) AS avatar_url";

/// SQL condition (on `users`) for accounts that can be switched to on a shared device
/// without a password: local accounts with a PIN, and kids profiles (PIN optional).
pub const SWITCHABLE: &str =
    "users.kind = 'local' AND (users.pin_hash IS NOT NULL OR users.max_age IS NOT NULL)";

/// The signed-in user of a request, set by [`require_auth`].
#[derive(Debug, Clone)]
pub struct CurrentUser {
    pub user: User,
    pub session_id: i64,
}

impl CurrentUser {
    pub fn is_admin(&self) -> bool {
        matches!(self.user.role, Role::Owner | Role::Admin)
    }

    pub fn require_admin(&self) -> Result<(), ApiError> {
        match self.user.role {
            Role::Owner | Role::Admin => Ok(()),
            Role::User => Err(ApiError::Forbidden),
        }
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

/// Removes sessions unused for [`SESSION_IDLE_DAYS`].
pub async fn remove_expired_sessions(db: &SqlitePool) -> Result<u64, ApiError> {
    Ok(sqlx::query(&format!(
        "DELETE FROM sessions
         WHERE last_used_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-{SESSION_IDLE_DAYS} days')"
    ))
    .execute(db)
    .await?
    .rows_affected())
}

/// Creates a session for `user_id` and returns its token.
pub async fn create_session(db: &SqlitePool, user_id: i64, name: &str) -> Result<String, ApiError> {
    let token = new_token();
    sqlx::query(&format!(
        "INSERT INTO sessions (user_id, name, token_hash, created_at, last_used_at)
         VALUES (?, ?, ?, {NOW}, {NOW})"
    ))
    .bind(user_id)
    .bind(name)
    .bind(token_hash(&token))
    .execute(db)
    .await?;
    Ok(token)
}

#[derive(sqlx::FromRow)]
struct SessionRow {
    session_id: i64,
    stale: bool,
    expired: bool,
    #[sqlx(flatten)]
    user: User,
}

/// Resolves a token to its user; `None` when unknown or revoked.
pub async fn resolve_session(
    db: &SqlitePool,
    token: &str,
) -> Result<Option<CurrentUser>, ApiError> {
    let row: Option<SessionRow> = sqlx::query_as(&format!(
        "SELECT s.id AS session_id,
                s.last_used_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-5 minutes') AS stale,
                s.last_used_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-{SESSION_IDLE_DAYS} days') AS expired,
                {USER_COLUMNS}
         FROM sessions s JOIN users ON users.id = s.user_id
         WHERE s.token_hash = ?"
    ))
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
        sqlx::query(&format!(
            "UPDATE sessions SET last_used_at = {NOW} WHERE id = ?"
        ))
        .bind(row.session_id)
        .execute(db)
        .await?;
    }
    Ok(Some(CurrentUser {
        user: row.user,
        session_id: row.session_id,
    }))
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
    request.extensions_mut().insert(user);
    Ok(next.run(request).await)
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
