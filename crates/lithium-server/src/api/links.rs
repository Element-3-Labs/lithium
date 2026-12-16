//! Linking devices: a device that is signed in to some servers hands them to another device of
//! the same person, without any account outside those servers. The giving device mints a device
//! token on each server (`POST /me/devices`), leaves the bundle here under a short code
//! (`POST /links`), and the other device claims it with the code (`POST /links/claim`).

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{self, CurrentUser};
use crate::error::{ApiError, ApiJson};

/// How long a code can be claimed.
const VALID_FOR: Duration = Duration::from_secs(10 * 60);
/// Servers in one bundle, and offers waiting at once on this server.
const MAX_SERVERS: usize = 20;
const MAX_OFFERS: usize = 200;
/// Throttle bucket shared by every wrong code: guessing is limited like passwords.
const CLAIM_BUCKET: &str = "\u{0}link-claim";

/// A server handed to another device, with that device's own token there.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct LinkedServer {
    /// Base URL, `http(s)://host[:port]`.
    pub url: String,
    pub name: String,
    /// The server's public key.
    pub key: String,
    /// A device token for the receiving device (from `POST /me/devices` on that server).
    pub token: String,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct LinkOffer {
    pub servers: Vec<LinkedServer>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct LinkCode {
    /// Six digits, valid once, for 10 minutes.
    pub code: String,
    pub expires_in_seconds: u64,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct LinkClaim {
    pub code: String,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct LinkBundle {
    pub servers: Vec<LinkedServer>,
}

/// Servers waiting under each code, with when they were left.
type Offers = HashMap<String, (Vec<LinkedServer>, Instant)>;

static OFFERS: LazyLock<Mutex<Offers>> = LazyLock::new(Mutex::default);

fn bounded(value: &str, max: usize) -> bool {
    !value.trim().is_empty() && value.len() <= max
}

fn validate(server: &LinkedServer) -> Result<(), ApiError> {
    let url_ok = (server.url.starts_with("http://") || server.url.starts_with("https://"))
        && bounded(&server.url, 300)
        && !server.url.contains(char::is_whitespace);
    if !url_ok
        || !bounded(&server.name, 100)
        || !bounded(&server.key, 100)
        || !bounded(&server.token, 200)
    {
        return Err(ApiError::BadRequest(
            "each server needs an http(s) address, a name, a key and a token".into(),
        ));
    }
    Ok(())
}

/// Leaves servers for another device of the signed-in person; returns the code to claim them.
#[utoipa::path(
    post,
    path = "/links",
    tag = "devices",
    request_body = LinkOffer,
    responses((status = 201, body = LinkCode), (status = 400, body = crate::error::Problem), (status = 429, body = crate::error::Problem))
)]
pub async fn offer(
    _current: CurrentUser,
    ApiJson(body): ApiJson<LinkOffer>,
) -> Result<(StatusCode, Json<LinkCode>), ApiError> {
    if body.servers.is_empty() || body.servers.len() > MAX_SERVERS {
        return Err(ApiError::BadRequest(format!(
            "send between 1 and {MAX_SERVERS} servers"
        )));
    }
    body.servers.iter().try_for_each(validate)?;
    let mut offers = OFFERS.lock().expect("links lock");
    offers.retain(|_, (_, at)| at.elapsed() < VALID_FOR);
    if offers.len() >= MAX_OFFERS {
        return Err(ApiError::TooManyRequests { retry_after: 60 });
    }
    let code = loop {
        let code = format!("{:06}", rand::random_range(0..1_000_000u32));
        if !offers.contains_key(&code) {
            break code;
        }
    };
    offers.insert(code.clone(), (body.servers, Instant::now()));
    Ok((
        StatusCode::CREATED,
        Json(LinkCode {
            code,
            expires_in_seconds: VALID_FOR.as_secs(),
        }),
    ))
}

/// The servers left under `code`, which then works no more; none past its time.
fn take(code: &str) -> Option<Vec<LinkedServer>> {
    let mut offers = OFFERS.lock().expect("links lock");
    offers.retain(|_, (_, at)| at.elapsed() < VALID_FOR);
    offers.remove(code).map(|(servers, _)| servers)
}

/// Claims the servers left under `code` (once). Wrong codes are throttled like passwords.
#[utoipa::path(
    post,
    path = "/links/claim",
    tag = "devices",
    security(()),
    request_body = LinkClaim,
    responses((status = 200, body = LinkBundle), (status = 404, body = crate::error::Problem), (status = 429, body = crate::error::Problem))
)]
pub async fn claim(
    State(state): State<AppState>,
    ApiJson(body): ApiJson<LinkClaim>,
) -> Result<Json<LinkBundle>, ApiError> {
    state.throttle.check(CLAIM_BUCKET)?;
    let code: String = body.code.chars().filter(char::is_ascii_digit).collect();
    match take(&code) {
        Some(servers) => Ok(Json(LinkBundle { servers })),
        None => {
            state.throttle.failed(CLAIM_BUCKET);
            Err(ApiError::NotFound)
        }
    }
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct NewDevice {
    /// How the device appears in the device list, e.g. "Living room TV".
    pub name: String,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct DeviceToken {
    pub token: String,
}

/// A new device session for the signed-in person, for another of their devices (linking).
#[utoipa::path(
    post,
    path = "/me/devices",
    operation_id = "create_device",
    tag = "me",
    request_body = NewDevice,
    responses((status = 201, body = DeviceToken), (status = 400, body = crate::error::Problem))
)]
pub async fn create_device(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<NewDevice>,
) -> Result<(StatusCode, Json<DeviceToken>), ApiError> {
    // A profile is opened from its holder's devices; it signs in nowhere on its own.
    if current.user.profile_of.is_some() {
        return Err(ApiError::Forbidden);
    }
    let name: String = body.name.trim().chars().take(100).collect();
    if name.is_empty() {
        return Err(ApiError::BadRequest("the device needs a name".into()));
    }
    let token = auth::create_session(&state.db, current.user.id, &name).await?;
    Ok((StatusCode::CREATED, Json(DeviceToken { token })))
}

/// Renames the device making the request (a linked device names itself once it knows its name).
#[utoipa::path(
    patch,
    path = "/me/device",
    operation_id = "rename_current_device",
    tag = "me",
    request_body = NewDevice,
    responses((status = 204, description = "Renamed"), (status = 400, body = crate::error::Problem))
)]
pub async fn rename_current(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<NewDevice>,
) -> Result<StatusCode, ApiError> {
    let name: String = body.name.trim().chars().take(100).collect();
    if name.is_empty() {
        return Err(ApiError::BadRequest("the device needs a name".into()));
    }
    sqlx::query("UPDATE sessions SET name = ? WHERE id = ?")
        .bind(name)
        .bind(current.session_id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_code_stops_working_after_its_ten_minutes() {
        let server = LinkedServer {
            url: "http://192.168.1.20:8730".into(),
            name: "Home".into(),
            key: "k3y".into(),
            token: "lit_a".into(),
        };
        // Letters: never a code handed out, which other tests may be doing.
        let left = |code: &str, ago: Duration| {
            let at = Instant::now().checked_sub(ago).expect("a clock past it");
            OFFERS
                .lock()
                .unwrap()
                .insert(code.into(), (vec![server.clone()], at));
        };
        left("fresh", VALID_FOR - Duration::from_secs(30));
        left("expired", VALID_FOR);
        assert!(take("expired").is_none());
        assert_eq!(take("fresh").unwrap()[0].token, "lit_a");
        assert!(take("fresh").is_none(), "a code works once");
    }
}
