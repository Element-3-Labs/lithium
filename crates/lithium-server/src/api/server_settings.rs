//! Server name and public name (admins), and public name resolution (anyone).

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::auth::Admin;
use crate::error::{ApiError, ApiJson, ApiQuery};
use crate::metadata::set_setting;
use crate::public_name::{self, SETTING_CHECKED_AT, SETTING_NAME, SETTING_STATUS, Status};

#[derive(Debug, Serialize, ToSchema)]
pub struct ServerSettings {
    /// Display name shown to apps and in invites.
    pub name: String,
    /// The server's public key (z-base-32).
    pub public_key: String,
    /// The owner's domain for this server, e.g. `den.example.com`.
    pub public_name: Option<String>,
    pub public_name_status: Status,
    /// Last DNS check (ISO 8601, UTC).
    pub public_name_checked_at: Option<String>,
    /// The TXT record to publish: name (when a public name is set) and value.
    pub dns_record_name: Option<String>,
    pub dns_record_value: String,
    /// Whether people may download media from this server (each person can still be switched off).
    pub downloads: bool,
    /// Shown to people while they can't reach this server (clients keep a copy).
    pub unavailable_message: Option<String>,
    /// The address apps use at home, set by an admin (`http://192.168.1.20:8730`).
    pub home_address: Option<String>,
    /// The address on the local network the server finds on its own.
    pub home_address_found: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateServerSettings {
    pub name: Option<String>,
    /// A domain you control; an empty string removes it.
    pub public_name: Option<String>,
    /// Allow people to download media.
    pub downloads: Option<bool>,
    /// At most 280 characters; an empty string removes it.
    pub unavailable_message: Option<String>,
    /// `http(s)://host[:port]`; an empty string removes it.
    pub home_address: Option<String>,
}

/// The `settings` key of the server-wide download switch (absent: off).
const SETTING_DOWNLOADS: &str = "media_downloads";
/// The `settings` key of the message for when the server can't be reached.
const SETTING_UNAVAILABLE: &str = "unavailable_message";
const UNAVAILABLE_MAX: usize = 280;
/// The `settings` key of the address apps use at home (absent: found on its own).
const SETTING_HOME: &str = "home_address";

/// The address apps use on the local network: the admin's, else the one found from `host`.
pub async fn home_address(state: &AppState, host: Option<&str>) -> anyhow::Result<Option<String>> {
    Ok(
        match crate::metadata::setting(&state.db, SETTING_HOME).await? {
            Some(set) => Some(set),
            None => crate::api::cast::lan_base(host, state.config.port),
        },
    )
}

/// `http(s)://host[:port]` with nothing after it, as typed or with `http://` added.
fn clean_home_address(value: &str) -> Result<String, ApiError> {
    let value = value.trim();
    let with_scheme = if value.contains("://") {
        value.to_owned()
    } else {
        format!("http://{value}")
    };
    let bad =
        || ApiError::BadRequest("the home address must look like http://192.168.1.20:8730".into());
    let url = reqwest::Url::parse(&with_scheme).map_err(|_| bad())?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host_str().is_none()
        || url.path() != "/"
        || url.query().is_some()
        || !url.username().is_empty()
    {
        return Err(bad());
    }
    Ok(url.origin().ascii_serialization())
}

/// The owner's message for when the server can't be reached, if any.
pub async fn unavailable_message(db: &sqlx::SqlitePool) -> anyhow::Result<Option<String>> {
    crate::metadata::setting(db, SETTING_UNAVAILABLE).await
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ResolveQuery {
    /// Public name to resolve, e.g. `den.example.com`.
    pub name: String,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Resolved {
    pub name: String,
    /// Public key of the server that name points to.
    pub public_key: String,
}

async fn read(state: &AppState) -> Result<ServerSettings, ApiError> {
    let (name,): (String,) = sqlx::query_as("SELECT name FROM server_identity WHERE id = 'self'")
        .fetch_one(&state.db)
        .await?;
    let (public_name, status, checked_at) = public_name::current(&state.db).await?;
    Ok(ServerSettings {
        name,
        public_key: state.identity.public_key.clone(),
        dns_record_name: public_name.as_deref().map(public_name::record_name),
        public_name,
        public_name_status: status,
        public_name_checked_at: checked_at,
        dns_record_value: public_name::record_value(&state.identity.public_key),
        downloads: crate::metadata::setting(&state.db, SETTING_DOWNLOADS)
            .await?
            .as_deref()
            == Some("true"),
        unavailable_message: unavailable_message(&state.db).await?,
        home_address: crate::metadata::setting(&state.db, SETTING_HOME).await?,
        home_address_found: crate::api::cast::lan_base(None, state.config.port),
    })
}

async fn check(state: &AppState) -> Result<(), ApiError> {
    public_name::check(&state.db, state.dns.as_ref(), &state.identity.public_key).await?;
    Ok(())
}

/// Server name and public name.
#[utoipa::path(
    get,
    path = "/settings/server",
    tag = "settings",
    responses((status = 200, body = ServerSettings), (status = 403, body = crate::error::Problem))
)]
pub async fn get_server(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<ServerSettings>, ApiError> {
    Ok(Json(read(&state).await?))
}

/// Renames the server or sets its public name (checked against DNS right away).
#[utoipa::path(
    put,
    path = "/settings/server",
    tag = "settings",
    request_body = UpdateServerSettings,
    responses(
        (status = 200, body = ServerSettings),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
    )
)]
pub async fn update_server(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<UpdateServerSettings>,
) -> Result<Json<ServerSettings>, ApiError> {
    let name = body
        .name
        .map(|name| {
            crate::db::clean_name(&name)
                .map(str::to_owned)
                .ok_or_else(|| ApiError::BadRequest("name must be 1 to 100 characters".into()))
        })
        .transpose()?;
    let public_name = body
        .public_name
        .map(|value| match value.trim() {
            "" => Ok(None),
            value => public_name::validate_name(value).map(Some),
        })
        .transpose()?;
    let unavailable = body
        .unavailable_message
        .map(|message| {
            let message = message.trim().to_owned();
            if message.chars().count() > UNAVAILABLE_MAX {
                Err(ApiError::BadRequest(format!(
                    "the message must be at most {UNAVAILABLE_MAX} characters"
                )))
            } else {
                Ok(message)
            }
        })
        .transpose()?;

    let home = body
        .home_address
        .map(|value| match value.trim() {
            "" => Ok(None),
            value => clean_home_address(value).map(Some),
        })
        .transpose()?;

    if let Some(home) = home {
        set_setting(&state.db, SETTING_HOME, home.as_deref()).await?;
    }
    if let Some(name) = name {
        // shortcut: the mDNS advertisement keeps the startup name until restart; re-registering it needs a handle on the running advertisement.
        crate::db::set_name(&state.db, &name).await?;
    }
    if let Some(downloads) = body.downloads {
        set_setting(&state.db, SETTING_DOWNLOADS, downloads.then_some("true")).await?;
    }
    if let Some(message) = unavailable {
        set_setting(
            &state.db,
            SETTING_UNAVAILABLE,
            Some(message.as_str()).filter(|m| !m.is_empty()),
        )
        .await?;
        state.events.publish(
            "server.changed",
            serde_json::json!({ "unavailable_message": Some(message).filter(|m| !m.is_empty()) }),
        );
    }
    if let Some(public_name) = public_name {
        set_setting(&state.db, SETTING_NAME, public_name.as_deref()).await?;
        set_setting(&state.db, SETTING_STATUS, None).await?;
        set_setting(&state.db, SETTING_CHECKED_AT, None).await?;
        check(&state).await?;
    }
    Ok(Json(read(&state).await?))
}

/// Checks the public name's DNS record again.
#[utoipa::path(
    post,
    path = "/settings/server/verify",
    tag = "settings",
    responses((status = 200, body = ServerSettings), (status = 403, body = crate::error::Problem))
)]
pub async fn verify(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<ServerSettings>, ApiError> {
    check(&state).await?;
    Ok(Json(read(&state).await?))
}

/// Resolves any Lithium server's public name to its key, through DNS.
#[utoipa::path(
    get,
    path = "/resolve",
    tag = "system",
    security(()),
    params(ResolveQuery),
    responses(
        (status = 200, body = Resolved),
        (status = 400, body = crate::error::Problem),
        (status = 404, description = "No Lithium record for this name", body = crate::error::Problem),
    )
)]
pub async fn resolve(
    State(state): State<AppState>,
    ApiQuery(query): ApiQuery<ResolveQuery>,
) -> Result<Json<Resolved>, ApiError> {
    let name = public_name::validate_name(&query.name)?;
    let key = public_name::resolve(state.dns.as_ref(), &name)
        .await
        .map_err(|e| {
            tracing::warn!(name, error = format!("{e:#}"), "cannot resolve public name");
            ApiError::NotFound
        })?
        .ok_or(ApiError::NotFound)?;
    Ok(Json(Resolved {
        name,
        public_key: key,
    }))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateRemote {
    pub enabled: Option<bool>,
    /// A self-hosted iroh relay (`https://…`); an empty string goes back to n0's public relays.
    pub relay: Option<String>,
}

pub(crate) async fn remote_status(
    state: &AppState,
) -> Result<crate::remote::RemoteStatus, ApiError> {
    let enabled = crate::remote::enabled(&state.db).await?;
    let relay = crate::metadata::setting(&state.db, crate::remote::SETTING_RELAY).await?;
    Ok(state
        .remote
        .status(enabled, &state.identity.public_key, relay)
        .await)
}

/// Remote access: whether it's on, the node id apps and servers dial, relay and addresses.
#[utoipa::path(operation_id = "remote_status", get, path = "/remote", tag = "settings",
    responses((status = 200, body = crate::remote::RemoteStatus), (status = 403, body = crate::error::Problem)))]
pub async fn get_remote(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<crate::remote::RemoteStatus>, ApiError> {
    Ok(Json(remote_status(&state).await?))
}

/// Turns remote access on or off, or sets a custom relay. The endpoint restarts.
#[utoipa::path(operation_id = "update_remote", put, path = "/settings/remote", tag = "settings", request_body = UpdateRemote,
    responses((status = 200, body = crate::remote::RemoteStatus), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn update_remote(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<UpdateRemote>,
) -> Result<Json<crate::remote::RemoteStatus>, ApiError> {
    if let Some(relay) = body.relay.as_deref().map(str::trim) {
        if !relay.is_empty()
            && (!relay.starts_with("https://") || relay.parse::<iroh::RelayUrl>().is_err())
        {
            return Err(ApiError::BadRequest(
                "the relay must be an https:// URL".into(),
            ));
        }
        crate::metadata::set_setting(
            &state.db,
            crate::remote::SETTING_RELAY,
            (!relay.is_empty()).then_some(relay),
        )
        .await?;
    }
    if let Some(enabled) = body.enabled {
        crate::metadata::set_setting(
            &state.db,
            crate::remote::SETTING_ENABLED,
            Some(if enabled { "on" } else { "off" }),
        )
        .await?;
    }
    if crate::remote::enabled(&state.db).await? {
        let network = crate::remote::network(&state.db, &state.remote_network).await?;
        state.remote.start(&state.data_dir, network).await;
    } else {
        state.remote.stop().await;
    }
    Ok(Json(remote_status(&state).await?))
}

/// The anonymous daily usage count (`crate::usage`).
#[derive(Debug, Serialize, ToSchema)]
pub struct UsageCount {
    /// Whether this server is counted ("Count this server in Lithium's usage numbers").
    pub enabled: bool,
    /// The UTC day of the last count sent (`YYYY-MM-DD`).
    pub last_sent: Option<String>,
    /// Exactly what the next count would send.
    #[schema(value_type = Object)]
    pub preview: serde_json::Value,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateUsageCount {
    pub enabled: bool,
}

async fn usage_count(state: &AppState) -> Result<UsageCount, ApiError> {
    Ok(UsageCount {
        enabled: crate::usage::enabled(&state.db).await?,
        last_sent: crate::usage::last_sent(&state.db)
            .await?
            .map(|d| d.to_string()),
        preview: crate::usage::payload(state, chrono::Utc::now()).await?,
    })
}

/// The usage count: on or off, and what it sends.
#[utoipa::path(
    get,
    path = "/server/usage",
    tag = "settings",
    responses((status = 200, body = UsageCount), (status = 403, body = crate::error::Problem))
)]
pub async fn get_usage(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<UsageCount>, ApiError> {
    Ok(Json(usage_count(&state).await?))
}

/// Turns the usage count on or off.
#[utoipa::path(
    put,
    path = "/server/usage",
    tag = "settings",
    request_body = UpdateUsageCount,
    responses((status = 200, body = UsageCount), (status = 403, body = crate::error::Problem))
)]
pub async fn update_usage(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<UpdateUsageCount>,
) -> Result<Json<UsageCount>, ApiError> {
    crate::usage::set_enabled(&state.db, body.enabled).await?;
    Ok(Json(usage_count(&state).await?))
}

#[cfg(test)]
mod tests {
    use super::clean_home_address;

    #[test]
    fn home_addresses_are_a_scheme_host_and_port() {
        assert_eq!(
            clean_home_address("192.168.1.20:8730").unwrap(),
            "http://192.168.1.20:8730"
        );
        assert_eq!(
            clean_home_address(" https://nas.local/ ").unwrap(),
            "https://nas.local"
        );
        for bad in [
            "ftp://nas",
            "http://nas/lithium",
            "http://a@nas",
            "http://nas?x=1",
            "http://",
        ] {
            assert!(clean_home_address(bad).is_err(), "{bad}");
        }
    }
}
