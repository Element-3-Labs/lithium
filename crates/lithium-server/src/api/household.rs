//! Households: the people who share Lithium installs (an owner, admins, family), each with their
//! own account on this server. Installs hold household tokens: `manage` (people and their access)
//! or `install` (list the people, open one's session with their PIN or password). One server, the
//! household's master, also keeps its config, encrypted by the installs.
//!
//! A household only ever reaches its own people and config: every query is filtered by the
//! household of the token (or of the signed-in person).

use axum::Json;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use serde::{Deserialize, Serialize};
use serde_json::json;
use utoipa::ToSchema;

use crate::AppState;
use crate::api::session::{is_unique_violation, start_session};
use crate::auth::{self, CurrentUser, NOW, Role, USER_COLUMNS, User, UserKind};
use crate::error::{ApiError, ApiJson, ApiPath};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Scope {
    Install,
    Manage,
}

/// The household of the request's household token; `manage` also passes where `install` is asked.
async fn household_of(
    state: &AppState,
    headers: &HeaderMap,
    wanted: Scope,
) -> Result<String, ApiError> {
    let token = auth::request_token(headers).ok_or(ApiError::Unauthorized)?;
    let row: Option<(i64, String, String)> =
        sqlx::query_as("SELECT id, household_id, scope FROM household_tokens WHERE token_hash = ?")
            .bind(auth::token_hash(token))
            .fetch_optional(&state.db)
            .await?;
    let (id, household, scope) = row.ok_or(ApiError::Unauthorized)?;
    if wanted == Scope::Manage && scope != "manage" {
        return Err(ApiError::Forbidden);
    }
    sqlx::query(&format!(
        "UPDATE household_tokens SET last_used_at = {NOW} WHERE id = ?"
    ))
    .bind(id)
    .execute(&state.db)
    .await?;
    Ok(household)
}

/// A household id or person uid from an install: a UUID-like string.
fn validate_id(id: &str) -> Result<(), ApiError> {
    if (8..=64).contains(&id.len()) && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        Ok(())
    } else {
        Err(ApiError::BadRequest(
            "ids are 8 to 64 letters, digits or dashes".into(),
        ))
    }
}

async fn new_token(
    state: &AppState,
    household: &str,
    scope: Scope,
    owner: Option<i64>,
    name: &str,
) -> Result<String, ApiError> {
    let name: String = name.trim().chars().take(100).collect();
    let token = auth::random_secret("lih_");
    sqlx::query(&format!(
        "INSERT INTO household_tokens (household_id, scope, user_id, name, token_hash, created_at) VALUES (?, ?, ?, ?, ?, {NOW})"
    ))
    .bind(household)
    .bind(if scope == Scope::Manage { "manage" } else { "install" })
    .bind(owner)
    .bind(if name.is_empty() { "Lithium".into() } else { name })
    .bind(auth::token_hash(&token))
    .execute(&state.db)
    .await?;
    Ok(token)
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct LinkHousehold {
    pub household_id: String,
    /// The signed-in account's uid in the household.
    pub person_uid: String,
    /// The install asking, to recognise its token later.
    pub name: String,
}

/// A new household token, shown once.
#[derive(Debug, Serialize, ToSchema)]
pub struct HouseholdToken {
    pub token: String,
}

/// Links a household to this server: the signed-in owner or admin becomes its person
/// `person_uid`, and gets a manage token. A household already here can only be linked again by
/// one of its own people.
#[utoipa::path(
    operation_id = "link_household",
    post,
    path = "/household/link",
    tag = "household",
    request_body = LinkHousehold,
    responses(
        (status = 200, body = HouseholdToken),
        (status = 403, description = "Not an owner or admin, or not a person of that household", body = crate::error::Problem),
        (status = 409, description = "Already a person of another household, or the uid is taken", body = crate::error::Problem),
    )
)]
pub async fn link(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<LinkHousehold>,
) -> Result<Json<HouseholdToken>, ApiError> {
    current.require_admin()?;
    validate_id(&body.household_id)?;
    validate_id(&body.person_uid)?;
    let mut tx = crate::db::begin_write(&state.db).await?;
    let (mine, my_uid): (Option<String>, Option<String>) =
        sqlx::query_as("SELECT household_id, person_uid FROM users WHERE id = ?")
            .bind(current.user.id)
            .fetch_one(&mut *tx)
            .await?;
    let exists: Option<(String,)> = sqlx::query_as("SELECT id FROM households WHERE id = ?")
        .bind(&body.household_id)
        .fetch_optional(&mut *tx)
        .await?;
    match mine.as_deref() {
        Some(h) if h == body.household_id => {
            if my_uid.as_deref() != Some(&body.person_uid) {
                return Err(ApiError::Conflict(
                    "you are another person of this household".into(),
                ));
            }
        }
        Some(_) => {
            return Err(ApiError::Conflict(
                "you are a person of another household".into(),
            ));
        }
        // Someone else's household: only its own people link it again.
        None if exists.is_some() => return Err(ApiError::Forbidden),
        None => {
            sqlx::query(&format!(
                "INSERT INTO households (id, created_at) VALUES (?, {NOW})"
            ))
            .bind(&body.household_id)
            .execute(&mut *tx)
            .await?;
            sqlx::query("UPDATE users SET household_id = ?, person_uid = ? WHERE id = ?")
                .bind(&body.household_id)
                .bind(&body.person_uid)
                .bind(current.user.id)
                .execute(&mut *tx)
                .await
                .map_err(|e| {
                    if is_unique_violation(&e) {
                        ApiError::Conflict("that person is already here".into())
                    } else {
                        e.into()
                    }
                })?;
        }
    }
    tx.commit().await?;
    let token = new_token(
        &state,
        &body.household_id,
        Scope::Manage,
        Some(current.user.id),
        &body.name,
    )
    .await?;
    Ok(Json(HouseholdToken { token }))
}

/// An account that was a person of the household: another household can adopt it.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct FormerPerson {
    pub uid: String,
    pub user_id: i64,
}

/// Forgets this server's household (its owner only), so the server can join another one: its
/// config and tokens go, and its accounts stay, with their history, in no household. Answers who
/// was who, for the next household to adopt them.
#[utoipa::path(
    operation_id = "leave_household",
    delete,
    path = "/household",
    tag = "household",
    responses(
        (status = 200, body = Vec<FormerPerson>),
        (status = 403, description = "Not the owner", body = crate::error::Problem),
    )
)]
pub async fn leave(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<FormerPerson>>, ApiError> {
    if current.user.role != Role::Owner {
        return Err(ApiError::Forbidden);
    }
    let mut tx = crate::db::begin_write(&state.db).await?;
    let former: Vec<FormerPerson> = sqlx::query_as(
        "SELECT person_uid AS uid, id AS user_id FROM users WHERE person_uid IS NOT NULL ORDER BY id",
    )
    .fetch_all(&mut *tx)
    .await?;
    sqlx::query("DELETE FROM household_tokens")
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "UPDATE users SET household_id = NULL, person_uid = NULL WHERE household_id IS NOT NULL",
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query("DELETE FROM households")
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(former))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct NewInstall {
    pub name: String,
}

/// Creates an install token (manage token only): it lists the people and opens their sessions.
#[utoipa::path(
    operation_id = "create_household_install",
    post,
    path = "/household/installs",
    tag = "household",
    request_body = NewInstall,
    responses((status = 200, body = HouseholdToken), (status = 401, body = crate::error::Problem), (status = 403, body = crate::error::Problem))
)]
pub async fn create_install(
    State(state): State<AppState>,
    headers: HeaderMap,
    ApiJson(body): ApiJson<NewInstall>,
) -> Result<Json<HouseholdToken>, ApiError> {
    let household = household_of(&state, &headers, Scope::Manage).await?;
    let token = new_token(&state, &household, Scope::Install, None, &body.name).await?;
    Ok(Json(HouseholdToken { token }))
}

/// A person of the household, as this server knows them.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct HouseholdPerson {
    pub uid: String,
    pub display_name: String,
    /// This server's role for their account: owners and admins enter with their password.
    pub role: Role,
    pub avatar_url: Option<String>,
    pub has_pin: bool,
    pub max_age: Option<i64>,
    /// Libraries they see (role `user`); owners and admins see all.
    #[sqlx(skip)]
    pub library_ids: Vec<i64>,
}

const PERSON: &str = "SELECT users.person_uid AS uid, users.display_name AS display_name, users.role AS role,
    users.pin_hash IS NOT NULL AS has_pin, users.max_age AS max_age,
    COALESCE((SELECT '/api/v1/users/' || a.user_id || '/avatar?v=' || a.version
     FROM user_avatars a WHERE a.user_id = users.id),
     CASE WHEN users.email IS NOT NULL THEN '/api/v1/users/' || users.id || '/avatar?v=gravatar' END) AS avatar_url
    FROM users WHERE users.household_id = ?";

/// The household's people on this server.
#[utoipa::path(
    operation_id = "list_household_people",
    get,
    path = "/household/people",
    tag = "household",
    responses((status = 200, body = Vec<HouseholdPerson>), (status = 401, body = crate::error::Problem))
)]
pub async fn people(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<HouseholdPerson>>, ApiError> {
    let household = household_of(&state, &headers, Scope::Install).await?;
    let mut people: Vec<HouseholdPerson> = sqlx::query_as(&format!(
        "{PERSON} ORDER BY users.display_name COLLATE NOCASE"
    ))
    .bind(&household)
    .fetch_all(&state.db)
    .await?;
    for person in &mut people {
        person.library_ids = sqlx::query_scalar(
            "SELECT library_id FROM library_access JOIN users ON users.id = library_access.user_id
             WHERE users.household_id = ? AND users.person_uid = ? ORDER BY library_id",
        )
        .bind(&household)
        .bind(&person.uid)
        .fetch_all(&state.db)
        .await?;
    }
    Ok(Json(people))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct PutPerson {
    pub display_name: String,
    /// Adopt this existing account (role `user`, in no household): it keeps its history.
    pub adopt_user_id: Option<i64>,
    /// Kids profile: highest minimum age shown (0 to 21); null for none.
    pub max_age: Option<i64>,
    /// 4 to 8 digits; empty removes it; missing keeps it.
    pub pin: Option<String>,
    /// The libraries they see.
    pub library_ids: Vec<i64>,
    /// Language they speak, like `fr-FR`; empty clears it; missing keeps it.
    pub spoken_language: Option<String>,
    /// Language of descriptions, like `fr-FR`; empty clears it; missing keeps it.
    pub content_language: Option<String>,
}

async fn person_id(
    state: &AppState,
    household: &str,
    uid: &str,
) -> Result<Option<(i64, Role)>, ApiError> {
    Ok(
        sqlx::query_as("SELECT id, role FROM users WHERE household_id = ? AND person_uid = ?")
            .bind(household)
            .bind(uid)
            .fetch_optional(&state.db)
            .await?,
    )
}

/// Creates or updates a person (manage token): their name, kids limit, PIN and libraries.
/// Owners and admins join with their own session (`/household/link`) and aren't changed here.
#[utoipa::path(
    operation_id = "put_household_person",
    put,
    path = "/household/people/{uid}",
    tag = "household",
    params(("uid" = String, Path, description = "The person's uid in the household")),
    request_body = PutPerson,
    responses(
        (status = 200, body = HouseholdPerson),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, description = "No such account to adopt", body = crate::error::Problem),
        (status = 409, description = "The account to adopt is in a household already", body = crate::error::Problem),
    )
)]
pub async fn put_person(
    State(state): State<AppState>,
    headers: HeaderMap,
    ApiPath(uid): ApiPath<String>,
    ApiJson(body): ApiJson<PutPerson>,
) -> Result<Json<HouseholdPerson>, ApiError> {
    let household = household_of(&state, &headers, Scope::Manage).await?;
    validate_id(&uid)?;
    let display_name = auth::validate_display_name(&body.display_name)?;
    if body.max_age.is_some_and(|age| !(0..=21).contains(&age)) {
        return Err(ApiError::BadRequest("max_age must be 0 to 21".into()));
    }
    if let Some(pin) = body.pin.as_deref().filter(|pin| !pin.is_empty()) {
        crate::api::profiles::validate_pin(pin)?;
    }
    let spoken = body
        .spoken_language
        .as_deref()
        .map(auth::validate_locale)
        .transpose()?;
    let content = body
        .content_language
        .as_deref()
        .map(auth::validate_locale)
        .transpose()?;
    // The person's language follows them to their other servers.
    let languages: Vec<&str> = [
        ("spoken_language", spoken.is_some()),
        ("content_language", content.is_some()),
    ]
    .into_iter()
    .filter_map(|(name, set)| set.then_some(name))
    .collect();
    let mut tx = crate::db::begin_write(&state.db).await?;
    let existing: Option<(i64, Role)> =
        sqlx::query_as("SELECT id, role FROM users WHERE household_id = ? AND person_uid = ?")
            .bind(&household)
            .bind(&uid)
            .fetch_optional(&mut *tx)
            .await?;
    let id = match (existing, body.adopt_user_id) {
        (Some((_, role)), _) if role != Role::User => {
            return Err(ApiError::BadRequest(
                "owners and admins manage their own account".into(),
            ));
        }
        (Some((id, _)), None) => id,
        (Some((id, _)), Some(adopt)) if adopt == id => id,
        (Some(_), Some(_)) => {
            return Err(ApiError::Conflict(
                "this person already has an account here".into(),
            ));
        }
        (None, Some(adopt)) => {
            let account: Option<(UserKind, Role, Option<String>)> =
                sqlx::query_as("SELECT kind, role, household_id FROM users WHERE id = ?")
                    .bind(adopt)
                    .fetch_optional(&mut *tx)
                    .await?;
            match account {
                None => return Err(ApiError::NotFound),
                Some((UserKind::Local, Role::User, None)) => {}
                Some((_, _, Some(_))) => {
                    return Err(ApiError::Conflict(
                        "that account is in a household already".into(),
                    ));
                }
                Some(_) => {
                    return Err(ApiError::BadRequest(
                        "only local accounts that watch can be adopted".into(),
                    ));
                }
            }
            sqlx::query("UPDATE users SET household_id = ?, person_uid = ? WHERE id = ?")
                .bind(&household)
                .bind(&uid)
                .bind(adopt)
                .execute(&mut *tx)
                .await?;
            adopt
        }
        (None, None) => {
            // No password anyone knows: they enter through the household's installs.
            let unusable = auth::hash_password(auth::new_token()).await?;
            sqlx::query_scalar(&format!(
                "INSERT INTO users (username, display_name, password_hash, role, household_id, person_uid, created_at)
                 VALUES (?, ?, ?, 'user', ?, ?, {NOW}) RETURNING id"
            ))
            .bind(format!("household-{uid}"))
            .bind(&display_name)
            .bind(unusable)
            .bind(&household)
            .bind(&uid)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| if is_unique_violation(&e) { ApiError::Conflict("that person is already here".into()) } else { e.into() })?
        }
    };
    sqlx::query(
        "UPDATE users SET display_name = ?1, max_age = ?2,
            spoken_language = CASE WHEN ?3 THEN ?4 ELSE spoken_language END,
            content_language = CASE WHEN ?5 THEN ?6 ELSE content_language END
         WHERE id = ?7",
    )
    .bind(&display_name)
    .bind(body.max_age)
    .bind(spoken.is_some())
    .bind(spoken.flatten())
    .bind(content.is_some())
    .bind(content.flatten())
    .bind(id)
    .execute(&mut *tx)
    .await?;
    if let Some(pin) = body.pin {
        crate::api::profiles::store_pin(&mut tx, id, Some(pin).filter(|pin| !pin.is_empty()))
            .await?;
    }
    let mut library_ids = body.library_ids;
    library_ids.sort_unstable();
    library_ids.dedup();
    sqlx::query("DELETE FROM library_access WHERE user_id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    for library_id in &library_ids {
        let inserted = sqlx::query("INSERT INTO library_access (library_id, user_id) SELECT id, ? FROM libraries WHERE id = ?")
            .bind(id)
            .bind(library_id)
            .execute(&mut *tx)
            .await?;
        if inserted.rows_affected() == 0 {
            return Err(ApiError::BadRequest(format!(
                "unknown library {library_id}"
            )));
        }
    }
    tx.commit().await?;
    // The person's language follows them to their other servers.
    if !languages.is_empty() {
        crate::sync::stamp_settings(&state, id, &languages).await?;
    }
    let mut person: HouseholdPerson = sqlx::query_as(&format!("{PERSON} AND users.id = ?"))
        .bind(&household)
        .bind(id)
        .fetch_one(&state.db)
        .await?;
    person.library_ids = sqlx::query_scalar(
        "SELECT library_id FROM library_access WHERE user_id = ? ORDER BY library_id",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(person))
}

/// Takes a person out of the household (manage token) and signs them out here. Their account
/// and history stay: an admin of this server can delete it.
#[utoipa::path(
    operation_id = "remove_household_person",
    delete,
    path = "/household/people/{uid}",
    tag = "household",
    params(("uid" = String, Path, description = "The person's uid in the household")),
    responses((status = 204), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem))
)]
pub async fn remove_person(
    State(state): State<AppState>,
    headers: HeaderMap,
    ApiPath(uid): ApiPath<String>,
) -> Result<StatusCode, ApiError> {
    let household = household_of(&state, &headers, Scope::Manage).await?;
    let (id, role) = person_id(&state, &household, &uid)
        .await?
        .ok_or(ApiError::NotFound)?;
    if role != Role::User {
        return Err(ApiError::BadRequest(
            "owners and admins manage their own account".into(),
        ));
    }
    let mut tx = crate::db::begin_write(&state.db).await?;
    sqlx::query("UPDATE users SET household_id = NULL, person_uid = NULL WHERE id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM sessions WHERE user_id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct OpenPerson {
    /// Their PIN, when they have one.
    pub pin: Option<String>,
    /// Owners and admins: their password.
    pub password: Option<String>,
    pub device_name: Option<String>,
}

/// Opens a session for a person (install token): with their PIN when they have one, with their
/// password when they are an owner or admin here, or with nothing else for an owner or admin
/// using the manage token they linked. 10 failures in 15 minutes give 429.
#[utoipa::path(
    operation_id = "open_household_person",
    post,
    path = "/household/people/{uid}/session",
    tag = "household",
    params(("uid" = String, Path, description = "The person's uid in the household")),
    request_body = OpenPerson,
    responses(
        (status = 200, body = crate::api::session::Session),
        (status = 401, description = "Wrong PIN or password", body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
        (status = 429, body = crate::error::Problem),
    )
)]
pub async fn open_person(
    State(state): State<AppState>,
    headers: HeaderMap,
    ApiPath(uid): ApiPath<String>,
    ApiJson(body): ApiJson<OpenPerson>,
) -> Result<Response, ApiError> {
    let household = household_of(&state, &headers, Scope::Install).await?;
    let (id, role) = person_id(&state, &household, &uid)
        .await?
        .ok_or(ApiError::NotFound)?;
    // An owner's or admin's own manage token (unlocked by their password on the install).
    let own: Option<i64> = sqlx::query_scalar(
        "SELECT user_id FROM household_tokens WHERE token_hash = ? AND scope = 'manage' AND user_id = ?",
    )
    .bind(auth::token_hash(auth::request_token(&headers).unwrap_or_default()))
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .flatten();
    let key = format!("pin:{id}");
    state.throttle.check(&key)?;
    let (password_hash, pin_hash): (Option<String>, Option<String>) =
        sqlx::query_as("SELECT password_hash, pin_hash FROM users WHERE id = ?")
            .bind(id)
            .fetch_one(&state.db)
            .await?;
    let allowed = own.is_some()
        || match (role, pin_hash) {
            (Role::Owner | Role::Admin, _) => {
                auth::verify_password(body.password.unwrap_or_default(), password_hash).await
            }
            (Role::User, Some(hash)) => {
                auth::verify_password(body.pin.unwrap_or_default(), Some(hash)).await
            }
            (Role::User, None) => true,
        };
    if !allowed {
        state.throttle.failed(&key);
        return Err(ApiError::Unauthorized);
    }
    state.throttle.succeeded(&key);
    let user: User = sqlx::query_as(&format!(
        "SELECT {USER_COLUMNS} FROM users WHERE users.id = ?"
    ))
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    // The install token isn't a session: start_session must not drop it, so no headers.
    start_session(&state, user, body.device_name, &HeaderMap::new()).await
}

/// The household's config kept here (its master): opaque to the server.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct HouseholdConfig {
    /// 0 before the first write.
    pub version: i64,
    pub config: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct PutHouseholdConfig {
    /// The version this write is based on: another one gives 409.
    pub base_version: i64,
    /// At most 1 MB.
    pub config: String,
}

/// The household's config (a household token, or the session of one of its people).
#[utoipa::path(
    operation_id = "get_household_config",
    get,
    path = "/household/config",
    tag = "household",
    responses((status = 200, body = HouseholdConfig), (status = 401, body = crate::error::Problem), (status = 403, body = crate::error::Problem))
)]
pub async fn get_config(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<HouseholdConfig>, ApiError> {
    let household = match household_of(&state, &headers, Scope::Install).await {
        Ok(household) => household,
        Err(ApiError::Unauthorized) => {
            let token = auth::request_token(&headers).ok_or(ApiError::Unauthorized)?;
            let current = auth::resolve_session(&state.db, token)
                .await?
                .ok_or(ApiError::Unauthorized)?;
            let household: Option<String> =
                sqlx::query_scalar("SELECT household_id FROM users WHERE id = ?")
                    .bind(current.user.id)
                    .fetch_one(&state.db)
                    .await?;
            household.ok_or(ApiError::Forbidden)?
        }
        Err(e) => return Err(e),
    };
    let (version, config): (i64, Option<String>) =
        sqlx::query_as("SELECT version, config FROM households WHERE id = ?")
            .bind(&household)
            .fetch_one(&state.db)
            .await?;
    Ok(Json(HouseholdConfig { version, config }))
}

/// Replaces the household's config (manage token), making this server its master. Its people's
/// open apps hear `household.changed`.
#[utoipa::path(
    operation_id = "put_household_config",
    put,
    path = "/household/config",
    tag = "household",
    request_body = PutHouseholdConfig,
    responses(
        (status = 200, body = HouseholdConfig),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 409, description = "Changed since base_version", body = crate::error::Problem),
    )
)]
pub async fn put_config(
    State(state): State<AppState>,
    headers: HeaderMap,
    ApiJson(body): ApiJson<PutHouseholdConfig>,
) -> Result<Json<HouseholdConfig>, ApiError> {
    let household = household_of(&state, &headers, Scope::Manage).await?;
    if body.config.len() > 1_000_000 {
        return Err(ApiError::BadRequest(
            "the config is larger than 1 MB".into(),
        ));
    }
    let updated = sqlx::query(&format!(
        "UPDATE households SET config = ?, version = version + 1, updated_at = {NOW} WHERE id = ? AND version = ?"
    ))
    .bind(&body.config)
    .bind(&household)
    .bind(body.base_version)
    .execute(&state.db)
    .await?;
    if updated.rows_affected() == 0 {
        return Err(ApiError::Conflict(
            "the household changed: reload it".into(),
        ));
    }
    let version = body.base_version + 1;
    let sessions: Vec<i64> = sqlx::query_scalar("SELECT sessions.id FROM sessions JOIN users ON users.id = sessions.user_id WHERE users.household_id = ?")
        .bind(&household)
        .fetch_all(&state.db)
        .await?;
    state.events.publish_to(
        &sessions,
        "household.changed",
        json!({ "version": version }),
    );
    Ok(Json(HouseholdConfig {
        version,
        config: Some(body.config),
    }))
}

/// The household whose config this server keeps, if any (for installs setting up nearby).
pub async fn master_of(state: &AppState) -> Option<String> {
    sqlx::query_scalar(
        "SELECT id FROM households WHERE config IS NOT NULL ORDER BY updated_at DESC LIMIT 1",
    )
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten()
}
