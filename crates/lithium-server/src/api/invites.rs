//! Invite links: an admin picks a role and libraries; the person opening the link creates
//! their own account and is signed in.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::Response;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::api::session::{is_unique_violation, start_session};
use crate::auth::Admin;
use crate::auth::{self, NOW, Role, USER_COLUMNS, User};
use crate::error::{ApiError, ApiJson, ApiPath};

const DEFAULT_DAYS: u32 = 7;
const MAX_DAYS: u32 = 30;

#[derive(Debug, Deserialize, ToSchema)]
pub struct CreateInvite {
    /// `user` (default) or `admin`.
    pub role: Option<Role>,
    /// Libraries the new account may see (ignored for admins, who see everything).
    #[serde(default)]
    pub library_ids: Vec<i64>,
    /// Days until the link stops working: 1 to 30, default 7.
    pub expires_in_days: Option<u32>,
    /// Who the invite is for, shown in the pending list.
    pub note: Option<String>,
}

/// A pending invite.
#[derive(Debug, Serialize, ToSchema)]
pub struct Invite {
    pub id: i64,
    pub role: Role,
    pub library_ids: Vec<i64>,
    pub note: Option<String>,
    /// Display name of the admin who created it.
    pub created_by: String,
    pub created_at: String,
    pub expires_at: String,
    /// The secret code. Only returned once, when the invite is created.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
    /// For a friend with their own Lithium server: `lithium://join/<server>/<code>`. Only with the code.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub friend_link: Option<String>,
}

/// What someone opening an invite link sees before creating their account.
#[derive(Debug, Serialize, ToSchema)]
pub struct InviteInfo {
    pub server_name: String,
    /// Display name of the person who sent the invite.
    pub invited_by: String,
    pub role: Role,
    pub library_count: i64,
    pub expires_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct AcceptInvite {
    pub username: String,
    pub display_name: String,
    pub password: String,
    pub device_name: Option<String>,
}

#[derive(sqlx::FromRow)]
struct InviteRow {
    id: i64,
    role: Role,
    note: Option<String>,
    created_by: String,
    created_at: String,
    expires_at: String,
    library_ids: Option<String>,
}

impl From<InviteRow> for Invite {
    fn from(row: InviteRow) -> Self {
        let library_ids = row
            .library_ids
            .unwrap_or_default()
            .split(',')
            .filter_map(|id| id.parse().ok())
            .collect();
        Self {
            id: row.id,
            role: row.role,
            library_ids,
            note: row.note,
            created_by: row.created_by,
            created_at: row.created_at,
            expires_at: row.expires_at,
            code: None,
            friend_link: None,
        }
    }
}

/// Pending invites (unused and unexpired), newest first; `id` narrows to one.
async fn pending(state: &AppState, id: Option<i64>) -> Result<Vec<Invite>, ApiError> {
    let rows: Vec<InviteRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT i.id, i.role, i.note, u.display_name AS created_by, i.created_at, i.expires_at,
                (SELECT group_concat(library_id) FROM invite_libraries WHERE invite_id = i.id) AS library_ids
         FROM invites i JOIN users u ON u.id = i.created_by
         WHERE i.used_at IS NULL AND i.expires_at > {NOW} AND i.kind = 'person' AND (?1 IS NULL OR i.id = ?1)
         ORDER BY i.id DESC"
    )))
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(rows.into_iter().map(Invite::from).collect())
}

/// Pending invites.
#[utoipa::path(
    operation_id = "list_invites",
    get,
    path = "/invites",
    tag = "users",
    responses((status = 200, body = Vec<Invite>), (status = 403, body = crate::error::Problem))
)]
pub async fn list(State(state): State<AppState>, _: Admin) -> Result<Json<Vec<Invite>>, ApiError> {
    Ok(Json(pending(&state, None).await?))
}

/// Creates an invite. The response carries the code; it is never shown again.
#[utoipa::path(
    operation_id = "create_invite",
    post,
    path = "/invites",
    tag = "users",
    request_body = CreateInvite,
    responses(
        (status = 201, body = Invite),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
    )
)]
pub async fn create(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiJson(body): ApiJson<CreateInvite>,
) -> Result<(StatusCode, Json<Invite>), ApiError> {
    let role = body.role.unwrap_or(Role::User);
    if role == Role::Owner {
        return Err(ApiError::BadRequest("role must be admin or user".into()));
    }
    let days = body.expires_in_days.unwrap_or(DEFAULT_DAYS);
    if !(1..=MAX_DAYS).contains(&days) {
        return Err(ApiError::BadRequest(format!(
            "expires_in_days must be 1 to {MAX_DAYS}"
        )));
    }
    let note = body
        .note
        .map(|note| note.trim().to_owned())
        .filter(|note| !note.is_empty());
    if note.as_ref().is_some_and(|note| note.chars().count() > 100) {
        return Err(ApiError::BadRequest(
            "note must be at most 100 characters".into(),
        ));
    }

    let mut library_ids = body.library_ids;
    library_ids.sort_unstable();
    library_ids.dedup();

    let code = auth::random_secret("inv_");
    let mut tx = crate::db::begin_write(&state.db).await?;
    let (id,): (i64,) = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "INSERT INTO invites (code_hash, created_by, role, note, created_at, expires_at)
         VALUES (?, ?, ?, ?, {NOW}, strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?)) RETURNING id"
    )))
    .bind(auth::token_hash(&code))
    .bind(current.user.id)
    .bind(role)
    .bind(&note)
    .bind(format!("+{days} days"))
    .fetch_one(&mut *tx)
    .await?;
    for library_id in library_ids {
        let inserted = sqlx::query(
            "INSERT INTO invite_libraries (invite_id, library_id)
             SELECT ?, id FROM libraries WHERE id = ?",
        )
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

    let mut invite = pending(&state, Some(id))
        .await?
        .pop()
        .ok_or(ApiError::NotFound)?;
    // The verified public name reads better than the key; it's only used once DNS proves it.
    let name = crate::metadata::setting(&state.db, crate::public_name::SETTING_NAME).await?;
    let verified = crate::metadata::setting(&state.db, crate::public_name::SETTING_STATUS)
        .await?
        .as_deref()
        == Some("verified");
    let server = name
        .filter(|_| verified)
        .unwrap_or_else(|| state.identity.public_key.clone());
    invite.friend_link = Some(format!("lithium://join/{server}/{code}"));
    invite.code = Some(code);
    Ok((StatusCode::CREATED, Json(invite)))
}

/// Revokes a pending invite.
#[utoipa::path(
    operation_id = "revoke_invite",
    delete,
    path = "/invites/{id}",
    tag = "users",
    params(("id" = i64, Path, description = "Invite id")),
    responses(
        (status = 204, description = "Invite revoked"),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn revoke(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    let deleted = sqlx::query("DELETE FROM invites WHERE id = ? AND used_at IS NULL")
        .bind(id)
        .execute(&state.db)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(sqlx::FromRow)]
pub(crate) struct CodeRow {
    pub id: i64,
    pub role: Role,
    invited_by: String,
    expires_at: String,
    used: bool,
    expired: bool,
    library_count: i64,
}

/// Finds a usable invite by code: unknown, revoked and expired codes are `404`, used ones `409`.
/// `kind` is `person` (invites) or `link` (server link codes): one can't be used as the other.
pub(crate) async fn by_code(state: &AppState, code: &str, kind: &str) -> Result<CodeRow, ApiError> {
    let row: Option<CodeRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT i.id, i.role, u.display_name AS invited_by, i.expires_at,
                i.used_at IS NOT NULL AS used, i.expires_at <= {NOW} AS expired,
                (SELECT count(*) FROM invite_libraries WHERE invite_id = i.id) AS library_count
         FROM invites i JOIN users u ON u.id = i.created_by
         WHERE i.code_hash = ? AND i.kind = ?"
    )))
    .bind(auth::token_hash(code))
    .bind(kind)
    .fetch_optional(&state.db)
    .await?;
    match row {
        Some(row) if row.used => Err(ApiError::Conflict(
            "this invite was already used; sign in instead".into(),
        )),
        Some(row) if !row.expired => Ok(row),
        _ => Err(ApiError::NotFound),
    }
}

/// What an invite link offers. Public: the code is the authorization.
#[utoipa::path(
    operation_id = "get_invite",
    get,
    path = "/join/{code}",
    tag = "auth",
    security(()),
    params(("code" = String, Path, description = "Invite code")),
    responses(
        (status = 200, body = InviteInfo),
        (status = 404, description = "Unknown, revoked or expired", body = crate::error::Problem),
        (status = 409, description = "Already used", body = crate::error::Problem),
    )
)]
pub async fn info(
    State(state): State<AppState>,
    ApiPath(code): ApiPath<String>,
) -> Result<Json<InviteInfo>, ApiError> {
    let row = by_code(&state, &code, "person").await?;
    let (server_name,): (String,) =
        sqlx::query_as("SELECT name FROM server_identity WHERE id = 'self'")
            .fetch_one(&state.db)
            .await?;
    Ok(Json(InviteInfo {
        server_name,
        invited_by: row.invited_by,
        role: row.role,
        library_count: row.library_count,
        expires_at: row.expires_at,
    }))
}

/// Accepts an invite: creates the account with the invite's role and libraries, signs it in.
#[utoipa::path(
    operation_id = "accept_invite",
    post,
    path = "/join/{code}",
    tag = "auth",
    security(()),
    params(("code" = String, Path, description = "Invite code")),
    request_body = AcceptInvite,
    responses(
        (status = 200, description = "Account created and signed in; also sets the session cookie", body = crate::api::session::Session),
        (status = 400, body = crate::error::Problem),
        (status = 404, description = "Unknown, revoked or expired", body = crate::error::Problem),
        (status = 409, description = "Already used, or username taken", body = crate::error::Problem),
        (status = 429, body = crate::error::Problem),
    )
)]
pub async fn accept(
    State(state): State<AppState>,
    headers: axum::http::HeaderMap,
    ApiPath(code): ApiPath<String>,
    ApiJson(body): ApiJson<AcceptInvite>,
) -> Result<Response, ApiError> {
    // Throttled per code: limits probing usernames through one valid link.
    let key = format!("invite:{}", auth::token_hash(&code));
    state.throttle.check(&key)?;
    let result = create_account(&state, &code, body).await;
    match result {
        Ok((user, device_name)) => {
            state.throttle.succeeded(&key);
            tracing::info!(username = %user.username, "invite accepted");
            start_session(&state, user, device_name, &headers).await
        }
        Err(e) => {
            state.throttle.failed(&key);
            Err(e)
        }
    }
}

async fn create_account(
    state: &AppState,
    code: &str,
    body: AcceptInvite,
) -> Result<(User, Option<String>), ApiError> {
    let invite = by_code(state, code, "person").await?;
    auth::validate_username(&body.username)?;
    let display_name = auth::validate_display_name(&body.display_name)?;
    auth::validate_password(&body.password)?;
    let hash = auth::hash_password(body.password).await?;

    let used = || ApiError::Conflict("this invite was already used; sign in instead".into());
    let mut tx = crate::db::begin_write(&state.db).await?;
    let claimed = sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE invites SET used_at = {NOW}
         WHERE id = ? AND used_at IS NULL AND expires_at > {NOW}"
    )))
    .bind(invite.id)
    .execute(&mut *tx)
    .await?;
    if claimed.rows_affected() == 0 {
        return Err(used());
    }
    let user: User = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "INSERT INTO users (username, display_name, password_hash, role, created_at)
         VALUES (?, ?, ?, ?, {NOW}) RETURNING {USER_COLUMNS}"
    )))
    .bind(&body.username)
    .bind(display_name)
    .bind(hash)
    .bind(invite.role)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| {
        if is_unique_violation(&e) {
            ApiError::Conflict("username is already taken".into())
        } else {
            e.into()
        }
    })?;
    sqlx::query("UPDATE invites SET used_by = ? WHERE id = ?")
        .bind(user.id)
        .bind(invite.id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO library_access (library_id, user_id)
         SELECT library_id, ? FROM invite_libraries WHERE invite_id = ?",
    )
    .bind(user.id)
    .bind(invite.id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok((user, body.device_name))
}
