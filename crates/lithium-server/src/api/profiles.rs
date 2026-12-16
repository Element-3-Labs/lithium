//! Profiles of an account: the family members of the person who signs in (the holder). A profile
//! is a `user` account tied to its holder (`users.profile_of`): it has its own play state and
//! settings, never signs in on its own, and never gets more than its holder. The holder manages
//! profiles with their password; any of the family opens another's session on a device, with its
//! PIN when it has one. Profiles travel to the holder's other servers as `profile:<uid>` entries
//! (see `crate::sync`).

use axum::Json;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;
use utoipa::ToSchema;

use crate::AppState;
use crate::api::session::{is_unique_violation, start_session};
use crate::auth::{self, CurrentUser, NOW, RequestPermission, Role, USER_COLUMNS, User, UserKind};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::parental::Limits;

/// 4 to 8 digits.
pub fn validate_pin(pin: &str) -> Result<(), ApiError> {
    if (4..=8).contains(&pin.len()) && pin.chars().all(|c| c.is_ascii_digit()) {
        Ok(())
    } else {
        Err(ApiError::BadRequest("the PIN must be 4 to 8 digits".into()))
    }
}

/// A profile's uid, chosen by the app so it is the same on every server: a UUID-like string.
fn validate_uid(uid: &str) -> Result<(), ApiError> {
    if (8..=64).contains(&uid.len()) && uid.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        Ok(())
    } else {
        Err(ApiError::BadRequest(
            "a profile uid is 8 to 64 letters, digits or dashes".into(),
        ))
    }
}

/// The holder of the caller's family: the caller, or the account the caller is a profile of.
fn family(user: &User) -> i64 {
    user.profile_of.unwrap_or(user.id)
}

/// A device session (not an API token).
fn device(current: &CurrentUser) -> Result<(), ApiError> {
    if current.scope.is_none() {
        Ok(())
    } else {
        Err(ApiError::Forbidden)
    }
}

/// The holder's own device session: a local account that isn't a profile.
fn require_holder(current: &CurrentUser) -> Result<(), ApiError> {
    device(current)?;
    if current.user.kind == UserKind::Local && current.user.profile_of.is_none() {
        Ok(())
    } else {
        Err(ApiError::Forbidden)
    }
}

/// Errors with 403 unless `password` is the holder's password.
pub(crate) async fn confirm_password(
    state: &AppState,
    current: &CurrentUser,
    password: String,
) -> Result<(), ApiError> {
    require_holder(current)?;
    let (hash,): (Option<String>,) = sqlx::query_as("SELECT password_hash FROM users WHERE id = ?")
        .bind(current.user.id)
        .fetch_one(&state.db)
        .await?;
    if auth::verify_password(password, hash).await {
        Ok(())
    } else {
        Err(ApiError::Forbidden)
    }
}

/// Stores a PIN hash for `user_id`, or removes it.
pub(crate) async fn store_pin(
    conn: &mut SqliteConnection,
    user_id: i64,
    pin: Option<String>,
) -> Result<(), ApiError> {
    let hash = match pin {
        Some(pin) => {
            validate_pin(&pin)?;
            Some(auth::hash_password(pin).await?)
        }
        None => None,
    };
    sqlx::query("UPDATE users SET pin_hash = ? WHERE id = ?")
        .bind(hash)
        .bind(user_id)
        .execute(conn)
        .await?;
    Ok(())
}

/// Caps `holder`'s profiles to what the holder has: libraries, age limit, requests, downloads.
// shortcut: a holder's own tag limits and viewing hours aren't passed down to their profiles;
// admins set them per profile. Merge them here if holders with limits make profiles.
pub(crate) async fn cap(conn: &mut SqliteConnection, holder: i64) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE users SET
            max_age = CASE WHEN h.max_age IS NULL THEN users.max_age
                           ELSE min(coalesce(users.max_age, h.max_age), h.max_age) END,
            requests = CASE WHEN users.requests = 'none' THEN 'none' ELSE h.requests END,
            downloads = h.downloads
         FROM (SELECT max_age, requests, downloads FROM users WHERE id = ?1) AS h
         WHERE users.profile_of = ?1",
    )
    .bind(holder)
    .execute(&mut *conn)
    .await?;
    // Owners and admins see every library: their profiles keep theirs.
    sqlx::query(
        "DELETE FROM library_access
         WHERE user_id IN (SELECT id FROM users WHERE profile_of = ?1)
           AND (SELECT role FROM users WHERE id = ?1) = 'user'
           AND library_id NOT IN (SELECT library_id FROM library_access WHERE user_id = ?1)",
    )
    .bind(holder)
    .execute(conn)
    .await?;
    Ok(())
}

/// A profile as its `profile:<uid>` entry carries it to the holder's other servers.
#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub(crate) struct Synced {
    pub name: String,
    pub max_age: Option<i64>,
    pub requests: bool,
    pub pin_hash: Option<String>,
    #[serde(flatten)]
    #[sqlx(skip)]
    pub limits: Limits,
}

/// Stamps profile `id`'s entry for its holder.
async fn stamp(conn: &mut SqliteConnection, holder: i64, id: i64) -> Result<(), ApiError> {
    let (uid, synced): (String, sqlx::types::Json<Synced>) = sqlx::query_as(
        "SELECT uid, json_object('name', display_name, 'max_age', max_age,
                    'requests', json(CASE WHEN requests = 'none' THEN 'false' ELSE 'true' END),
                    'pin_hash', pin_hash, 'blocked_tags', json(blocked_tags),
                    'allowed_tags', json(allowed_tags), 'schedule', json(schedule))
         FROM users WHERE id = ?",
    )
    .bind(id)
    .fetch_one(&mut *conn)
    .await?;
    let value = serde_json::to_string(&synced.0).map_err(anyhow::Error::from)?;
    crate::sync::touch(conn, holder, &format!("profile:{uid}"), &value, false).await?;
    Ok(())
}

/// Creates profile `uid` of `holder`, or updates it, and caps it. `pin_hash`: `None` keeps it.
/// Errors with 409 when `uid` is someone else here.
#[allow(clippy::too_many_arguments)]
async fn upsert(
    conn: &mut SqliteConnection,
    holder: i64,
    uid: &str,
    name: &str,
    max_age: Option<i64>,
    requests: Option<bool>,
    pin_hash: Option<Option<String>>,
    limits: &Limits,
) -> Result<i64, ApiError> {
    let existing: Option<(i64, Option<i64>)> =
        sqlx::query_as("SELECT id, profile_of FROM users WHERE uid = ?")
            .bind(uid)
            .fetch_optional(&mut *conn)
            .await?;
    let id = match existing {
        Some((id, Some(of))) if of == holder => id,
        Some(_) => return Err(ApiError::Conflict("that uid is someone else's".into())),
        None => {
            // A profile signs in only through its family: no password anyone knows.
            let unusable = auth::hash_password(auth::new_token()).await?;
            sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "INSERT INTO users (uid, username, display_name, password_hash, role, profile_of, created_at)
                 VALUES (?, ?, ?, ?, 'user', ?, {NOW}) RETURNING id"
            )))
            .bind(uid)
            .bind(format!("profile-{uid}"))
            .bind(name)
            .bind(unusable)
            .bind(holder)
            .fetch_one(&mut *conn)
            .await
            .map_err(|e| {
                if is_unique_violation(&e) {
                    ApiError::Conflict("that uid is someone else's".into())
                } else {
                    e.into()
                }
            })?
        }
    };
    sqlx::query(
        "UPDATE users SET display_name = ?, max_age = ?,
            requests = CASE WHEN ?3 IS NULL THEN requests WHEN ?3 THEN 'allowed' ELSE 'none' END,
            pin_hash = CASE WHEN ?4 THEN ?5 ELSE pin_hash END,
            blocked_tags = ?7, allowed_tags = ?8, schedule = ?9
         WHERE id = ?6",
    )
    .bind(name)
    .bind(max_age)
    .bind(requests)
    .bind(pin_hash.is_some())
    .bind(pin_hash.flatten())
    .bind(id)
    .bind(sqlx::types::Json(&limits.blocked_tags))
    .bind(limits.allowed_tags.as_ref().map(sqlx::types::Json))
    .bind(limits.schedule.as_ref().map(sqlx::types::Json))
    .execute(&mut *conn)
    .await?;
    cap(conn, holder).await?;
    Ok(id)
}

fn checked_age(max_age: Option<i64>) -> Result<Option<i64>, ApiError> {
    if max_age.is_some_and(|age| !(0..=21).contains(&age)) {
        return Err(ApiError::BadRequest("max_age must be 0 to 21".into()));
    }
    Ok(max_age)
}

fn folded(name: &str) -> String {
    use unicode_normalization::UnicodeNormalization;
    name.trim()
        .nfd()
        .filter(|c| !unicode_normalization::char::is_combining_mark(*c))
        .flat_map(char::to_lowercase)
        .collect()
}

/// Applies a `profile:<uid>` entry from the holder's other servers: creates, updates or deletes
/// the profile here. A new uid with the name of a profile already here takes that one over,
/// keeping its history, and the old uid's entry is removed so every server settles on the new one.
pub(crate) async fn apply_entry(
    conn: &mut SqliteConnection,
    holder: &User,
    uid: &str,
    value: &serde_json::Value,
    deleted: bool,
) -> Result<(), ApiError> {
    let bad = |m: &str| ApiError::BadRequest(m.into());
    if holder.kind != UserKind::Local || holder.profile_of.is_some() {
        return Err(bad("only an account holder has profiles"));
    }
    validate_uid(uid)?;
    if deleted {
        sqlx::query("DELETE FROM users WHERE uid = ? AND profile_of = ?")
            .bind(uid)
            .bind(holder.id)
            .execute(conn)
            .await?;
        return Ok(());
    }
    let synced: Synced = serde_json::from_value(value.clone()).map_err(|_| bad("not a profile"))?;
    let name = auth::validate_display_name(&synced.name)?;
    let max_age = checked_age(synced.max_age)?;
    let limits = synced.limits.checked()?;
    if synced
        .pin_hash
        .as_deref()
        .is_some_and(|h| !h.starts_with("$argon2") || h.len() > 512)
    {
        return Err(bad("not a PIN hash"));
    }
    let here: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM users WHERE uid = ?)")
        .bind(uid)
        .fetch_one(&mut *conn)
        .await?;
    if !here {
        let mine: Vec<(i64, String, String)> =
            sqlx::query_as("SELECT id, uid, display_name FROM users WHERE profile_of = ?")
                .bind(holder.id)
                .fetch_all(&mut *conn)
                .await?;
        if let Some((id, old, _)) = mine
            .into_iter()
            .find(|(_, _, n)| folded(n) == folded(&name))
        {
            sqlx::query("UPDATE users SET uid = ? WHERE id = ?")
                .bind(uid)
                .bind(id)
                .execute(&mut *conn)
                .await?;
            crate::sync::touch(conn, holder.id, &format!("profile:{old}"), "null", true).await?;
        }
    }
    upsert(
        conn,
        holder.id,
        uid,
        &name,
        max_age,
        Some(synced.requests),
        Some(synced.pin_hash),
        &limits,
    )
    .await?;
    Ok(())
}

// ---------- the API ----------

/// One of the family: the holder or a profile.
#[derive(Debug, Serialize, ToSchema)]
pub struct Profile {
    pub id: i64,
    /// The same on every server of the holder.
    pub uid: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    /// Whether opening it asks for a PIN.
    pub has_pin: bool,
    pub max_age: Option<i64>,
    /// The libraries it sees here.
    pub library_ids: Vec<i64>,
    /// Whether it may ask for titles.
    pub requests: bool,
    /// The account holder (the others are their profiles).
    pub holder: bool,
    /// Titles with any of these tags stay hidden.
    pub blocked_tags: Vec<String>,
    /// When set, only movies and shows with one of these tags are shown.
    pub allowed_tags: Option<Vec<String>>,
    /// Viewing hours (server time): outside them nothing plays.
    pub schedule: Option<Vec<crate::parental::Window>>,
}

async fn profile(state: &AppState, user: User) -> Result<Profile, ApiError> {
    let library_ids = sqlx::query_scalar(
        "SELECT id FROM libraries WHERE ?2 OR id IN (SELECT library_id FROM library_access WHERE user_id = ?1)
         ORDER BY id",
    )
    .bind(user.id)
    .bind(user.role != Role::User)
    .fetch_all(&state.db)
    .await?;
    Ok(Profile {
        id: user.id,
        uid: user.uid,
        display_name: user.display_name,
        avatar_url: user.avatar_url,
        has_pin: user.has_pin,
        max_age: user.max_age,
        library_ids,
        requests: user.requests != RequestPermission::None,
        holder: user.profile_of.is_none(),
        blocked_tags: user.blocked_tags,
        allowed_tags: user.allowed_tags,
        schedule: user.schedule,
    })
}

/// The caller's family: the holder first, then their profiles.
#[utoipa::path(
    operation_id = "list_my_profiles",
    get,
    path = "/me/profiles",
    tag = "me",
    responses((status = 200, body = Vec<Profile>))
)]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<Profile>>, ApiError> {
    if current.user.kind != UserKind::Local {
        return Ok(Json(Vec::new()));
    }
    let users: Vec<User> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {USER_COLUMNS} FROM users WHERE users.id = ?1 OR users.profile_of = ?1
         ORDER BY users.profile_of IS NOT NULL, users.display_name COLLATE NOCASE"
    )))
    .bind(family(&current.user))
    .fetch_all(&state.db)
    .await?;
    let mut out = Vec::with_capacity(users.len());
    for user in users {
        out.push(profile(&state, user).await?);
    }
    Ok(Json(out))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct PutProfile {
    pub display_name: String,
    /// Kids profile: highest minimum age shown (0 to 21); null for none. Never above the holder's.
    pub max_age: Option<i64>,
    /// The libraries it sees here: among the holder's.
    pub library_ids: Vec<i64>,
    /// Whether it may ask for titles (as the holder may); missing keeps it (new: yes).
    pub requests: Option<bool>,
    /// 4 to 8 digits; empty removes it; missing keeps it.
    pub pin: Option<String>,
    /// Titles with any of these tags stay hidden.
    #[serde(default)]
    pub blocked_tags: Vec<String>,
    /// Only movies and shows with one of these tags are shown; null or missing for no such limit.
    #[serde(default)]
    pub allowed_tags: Option<Vec<String>>,
    /// Viewing hours (server time); null or missing for any time.
    #[serde(default)]
    pub schedule: Option<Vec<crate::parental::Window>>,
}

/// Creates or updates one of the holder's profiles (the same uid on each of their servers).
#[utoipa::path(
    operation_id = "put_my_profile",
    put,
    path = "/me/profiles/{uid}",
    tag = "me",
    params(("uid" = String, Path, description = "The profile's uid, the same on every server")),
    request_body = PutProfile,
    responses(
        (status = 200, body = Profile),
        (status = 400, description = "Invalid, or a library the holder doesn't have", body = crate::error::Problem),
        (status = 403, description = "Not an account holder", body = crate::error::Problem),
        (status = 409, description = "The uid is someone else's", body = crate::error::Problem),
    )
)]
pub async fn put(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(uid): ApiPath<String>,
    ApiJson(body): ApiJson<PutProfile>,
) -> Result<Json<Profile>, ApiError> {
    require_holder(&current)?;
    validate_uid(&uid)?;
    if uid == current.user.uid {
        return Err(ApiError::BadRequest("that is you, not a profile".into()));
    }
    let name = auth::validate_display_name(&body.display_name)?;
    let max_age = checked_age(body.max_age)?;
    let limits = Limits {
        blocked_tags: body.blocked_tags,
        allowed_tags: body.allowed_tags,
        schedule: body.schedule,
    }
    .checked()?;
    if let Some(pin) = body.pin.as_deref().filter(|pin| !pin.is_empty()) {
        validate_pin(pin)?;
    }
    let pin_hash = match body.pin {
        None => None,
        Some(pin) if pin.is_empty() => Some(None),
        Some(pin) => Some(Some(auth::hash_password(pin).await?)),
    };
    let holder = current.user.id;
    let mut library_ids = body.library_ids;
    library_ids.sort_unstable();
    library_ids.dedup();
    let mut tx = crate::db::begin_write(&state.db).await?;
    let new = !sqlx::query_scalar::<_, bool>("SELECT EXISTS (SELECT 1 FROM users WHERE uid = ?)")
        .bind(&uid)
        .fetch_one(&mut *tx)
        .await?;
    let requests = body.requests.or(new.then_some(true));
    let id = upsert(
        &mut tx, holder, &uid, &name, max_age, requests, pin_hash, &limits,
    )
    .await?;
    sqlx::query("DELETE FROM library_access WHERE user_id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    for library_id in &library_ids {
        let inserted = sqlx::query(
            "INSERT INTO library_access (library_id, user_id)
             SELECT id, ?1 FROM libraries WHERE id = ?2
               AND (?3 OR id IN (SELECT library_id FROM library_access WHERE user_id = ?4))",
        )
        .bind(id)
        .bind(library_id)
        .bind(current.user.role != Role::User)
        .bind(holder)
        .execute(&mut *tx)
        .await?;
        if inserted.rows_affected() == 0 {
            return Err(ApiError::BadRequest(format!(
                "library {library_id} isn't one you can give"
            )));
        }
    }
    stamp(&mut tx, holder, id).await?;
    tx.commit().await?;
    crate::sync::changed(&state, holder).await?;
    let user = crate::sync::user(&state.db, id).await?;
    Ok(Json(profile(&state, user).await?))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ConfirmPassword {
    /// The holder's password.
    pub password: String,
}

/// Removes one of the holder's profiles, with its history here; its other servers remove it too.
#[utoipa::path(
    operation_id = "delete_my_profile",
    delete,
    path = "/me/profiles/{uid}",
    tag = "me",
    params(("uid" = String, Path, description = "The profile's uid")),
    request_body = ConfirmPassword,
    responses(
        (status = 204, description = "Removed"),
        (status = 403, description = "Wrong password, or not an account holder", body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn delete(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(uid): ApiPath<String>,
    ApiJson(body): ApiJson<ConfirmPassword>,
) -> Result<StatusCode, ApiError> {
    confirm_password(&state, &current, body.password).await?;
    let holder = current.user.id;
    let mut tx = crate::db::begin_write(&state.db).await?;
    let removed = sqlx::query("DELETE FROM users WHERE uid = ? AND profile_of = ?")
        .bind(&uid)
        .bind(holder)
        .execute(&mut *tx)
        .await?;
    // Removed here, or never here (a server that missed it): its other servers drop it.
    crate::sync::touch(&mut tx, holder, &format!("profile:{uid}"), "null", true).await?;
    tx.commit().await?;
    crate::sync::changed(&state, holder).await?;
    if removed.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct OpenProfile {
    /// Its PIN, when it has one.
    pub pin: Option<String>,
    /// Defaults to the current device's name.
    pub device_name: Option<String>,
}

/// Opens one of the family (a profile, or the holder) on this device: checks its PIN, then
/// replaces the device's session. 10 wrong PINs in 15 minutes give 429.
#[utoipa::path(
    operation_id = "open_my_profile",
    post,
    path = "/me/profiles/{uid}/session",
    tag = "me",
    params(("uid" = String, Path, description = "The profile's uid (or the holder's)")),
    request_body = OpenProfile,
    responses(
        (status = 200, description = "Signed in as the profile; also sets the session cookie", body = crate::api::session::Session),
        (status = 401, description = "Wrong PIN", body = crate::error::Problem),
        (status = 403, description = "Not a device session", body = crate::error::Problem),
        (status = 404, description = "Not one of the family", body = crate::error::Problem),
        (status = 429, body = crate::error::Problem),
    )
)]
pub async fn open(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(uid): ApiPath<String>,
    ApiJson(body): ApiJson<OpenProfile>,
) -> Result<Response, ApiError> {
    device(&current)?;
    if current.user.kind != UserKind::Local {
        return Err(ApiError::Forbidden);
    }
    let target: Option<(i64, Option<String>)> = sqlx::query_as(
        "SELECT id, pin_hash FROM users WHERE uid = ?1 AND (id = ?2 OR profile_of = ?2)",
    )
    .bind(&uid)
    .bind(family(&current.user))
    .fetch_optional(&state.db)
    .await?;
    let (id, pin_hash) = target.ok_or(ApiError::NotFound)?;
    let key = format!("pin:{id}");
    state.throttle.check(&key)?;
    if let Some(hash) = pin_hash
        && !auth::verify_password(body.pin.unwrap_or_default(), Some(hash)).await
    {
        state.throttle.failed(&key);
        return Err(ApiError::Unauthorized);
    }
    state.throttle.succeeded(&key);
    let device_name = match body.device_name {
        Some(name) => Some(name),
        None => {
            sqlx::query_scalar("SELECT name FROM sessions WHERE id = ?")
                .bind(current.session_id)
                .fetch_optional(&state.db)
                .await?
        }
    };
    let user = crate::sync::user(&state.db, id).await?;
    let response = start_session(&state, user, device_name, &HeaderMap::new()).await?;
    sqlx::query("DELETE FROM sessions WHERE id = ?")
        .bind(current.session_id)
        .execute(&state.db)
        .await?;
    Ok(response)
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct SetPin {
    pub pin: String,
    /// The account password, to confirm it's really you.
    pub password: String,
}

/// Stamps the holder's PIN for their other servers.
async fn stamp_pin(state: &AppState, user: i64) -> Result<(), ApiError> {
    crate::sync::stamp_settings(state, user, &["pin"]).await
}

/// Sets or changes the holder's own PIN: asked when one of their profiles opens their account.
#[utoipa::path(
    operation_id = "set_my_pin",
    put,
    path = "/me/pin",
    tag = "me",
    request_body = SetPin,
    responses(
        (status = 204, description = "PIN set"),
        (status = 400, body = crate::error::Problem),
        (status = 403, description = "Wrong password, or not an account holder", body = crate::error::Problem),
    )
)]
pub async fn set_pin(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<SetPin>,
) -> Result<StatusCode, ApiError> {
    validate_pin(&body.pin)?;
    confirm_password(&state, &current, body.password).await?;
    store_pin(
        &mut *state.db.acquire().await?,
        current.user.id,
        Some(body.pin),
    )
    .await?;
    stamp_pin(&state, current.user.id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Removes the holder's PIN.
#[utoipa::path(
    operation_id = "delete_my_pin",
    delete,
    path = "/me/pin",
    tag = "me",
    request_body = ConfirmPassword,
    responses(
        (status = 204, description = "PIN removed"),
        (status = 403, description = "Wrong password, or not an account holder", body = crate::error::Problem),
    )
)]
pub async fn remove_pin(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<ConfirmPassword>,
) -> Result<StatusCode, ApiError> {
    confirm_password(&state, &current, body.password).await?;
    store_pin(&mut *state.db.acquire().await?, current.user.id, None).await?;
    stamp_pin(&state, current.user.id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::folded;

    #[test]
    fn names_match_without_case_or_accents() {
        assert_eq!(folded(" Zoé "), folded("zoe"));
        assert_ne!(folded("Sam"), folded("Samuel"));
    }
}
