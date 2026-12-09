//! A person's notifications: their switches, their channels (with a test); and for admins, the
//! server's email and the server's own channels. Channel secrets are sealed and never sent back.

use std::collections::HashMap;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::Admin;
use crate::auth::{CurrentUser, NOW};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::notify::channels::{self, ChannelConfig, Smtp};
use crate::notify::whatsapp::{WhatsAppGroup, WhatsAppStatus};
use crate::notify::{
    self, Audience, CATALOG, CHANNEL_ROW, ChannelRow, Filters, Notice, Prefs, SERVER_CHANNEL_ROW,
    ServerChannelRow, Table,
};

/// One notification and the person's switch for it.
#[derive(Debug, Serialize, ToSchema)]
pub struct NotificationKind {
    pub key: String,
    /// Only admins get it.
    pub admin: bool,
    /// The person's switch.
    pub enabled: bool,
    /// Its default.
    pub default: bool,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct NotificationSettings {
    /// The main switch.
    pub on: bool,
    /// What this person can get, in order.
    pub kinds: Vec<NotificationKind>,
    /// Which new titles they're told about (absent fields: every library, no genre skipped, the
    /// default of what counts as new).
    pub filters: Filters,
    /// The server's email is set up (an Email channel can be added).
    pub email_ready: bool,
    /// The server has a WhatsApp number linked (a WhatsApp channel can be added).
    pub whatsapp_ready: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct NotificationChoice {
    pub on: bool,
    /// Per notification key; absent keys keep their default.
    #[serde(default)]
    pub kinds: HashMap<String, bool>,
    /// Which new titles they're told about; absent keeps the saved choice.
    pub filters: Option<Filters>,
}

/// Filters as given, checked: libraries `current` may see (any existing one for a server channel,
/// `current` = `None`), sorted; genres trimmed, without repeats, at most 100 of 60 characters.
async fn checked_filters(
    state: &AppState,
    current: Option<&CurrentUser>,
    mut filters: Filters,
) -> Result<Filters, ApiError> {
    if let Some(ids) = &mut filters.libraries {
        let access = current.map_or_else(
            || "1".to_owned(),
            |user| crate::library::library_access("l.id", user),
        );
        for id in ids.iter() {
            let known: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "SELECT count(*) FROM libraries l WHERE l.id = ? AND {access}"
            )))
            .bind(id)
            .fetch_one(&state.db)
            .await?;
            if known == 0 {
                return Err(ApiError::BadRequest(format!("no library {id}")));
            }
        }
        ids.sort_unstable();
        ids.dedup();
    }
    if let Some(genres) = &mut filters.skip_genres {
        let mut kept: Vec<String> = Vec::new();
        for genre in genres.iter().map(|g| g.trim()).filter(|g| !g.is_empty()) {
            if genre.chars().count() > 60 {
                return Err(ApiError::BadRequest(
                    "a genre is at most 60 characters".into(),
                ));
            }
            if !kept.iter().any(|k| k.eq_ignore_ascii_case(genre)) {
                kept.push(genre.to_owned());
            }
        }
        if kept.len() > 100 {
            return Err(ApiError::BadRequest("at most 100 genres".into()));
        }
        *genres = kept;
    }
    Ok(filters)
}

/// A person's (not an admin's) webhook, Discord, Slack or ntfy address must be outside the
/// server's own network.
async fn checked_reach(
    state: &AppState,
    admin: bool,
    kind: &str,
    secret: Option<&str>,
    config: Option<&ChannelConfig>,
) -> Result<(), ApiError> {
    if admin || state.notify.local_ok {
        return Ok(());
    }
    let target = match kind {
        "discord" | "slack" | "webhook" => secret.map(str::trim).filter(|s| !s.is_empty()),
        "ntfy" => config.and_then(|c| c.server.as_deref()),
        _ => None,
    };
    if let Some(target) = target
        && channels::on_own_network(target).await
    {
        return Err(ApiError::BadRequest(
            "the address points at the server's own network".into(),
        ));
    }
    Ok(())
}

/// Keys `current` may set: the catalog's, admin ones for admins only.
fn checked_keys(
    current: &CurrentUser,
    keys: impl IntoIterator<Item = impl AsRef<str>>,
) -> Result<(), ApiError> {
    for key in keys {
        match notify::kind(key.as_ref()) {
            Some(kind) if !kind.admin || current.is_admin() => {}
            _ => {
                return Err(ApiError::BadRequest(format!(
                    "unknown notification: {}",
                    key.as_ref()
                )));
            }
        }
    }
    Ok(())
}

async fn settings(
    state: &AppState,
    current: &CurrentUser,
) -> Result<NotificationSettings, ApiError> {
    let (saved, libraries): (Option<String>, Option<String>) =
        sqlx::query_as("SELECT notifications, notify_libraries FROM users WHERE id = ?")
            .bind(current.user.id)
            .fetch_one(&state.db)
            .await?;
    let prefs = Prefs::parse(saved.as_deref()).with_libraries(libraries.as_deref());
    Ok(NotificationSettings {
        on: prefs.on,
        kinds: CATALOG
            .iter()
            .filter(|k| !k.admin || current.is_admin())
            .map(|k| NotificationKind {
                key: k.key.into(),
                admin: k.admin,
                enabled: prefs.enabled(k),
                default: k.default,
            })
            .collect(),
        filters: prefs.filters,
        email_ready: channels::smtp(state).await?.is_some(),
        whatsapp_ready: state.whatsapp.linked(),
    })
}

/// The signed-in person's notification switches.
#[utoipa::path(get, path = "/me/notifications", operation_id = "get_my_notifications", tag = "notifications",
    responses((status = 200, body = NotificationSettings)))]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<NotificationSettings>, ApiError> {
    Ok(Json(settings(&state, &current).await?))
}

/// Saves the signed-in person's notification switches.
#[utoipa::path(put, path = "/me/notifications", operation_id = "put_my_notifications", tag = "notifications",
    request_body = NotificationChoice,
    responses((status = 200, body = NotificationSettings), (status = 400, body = crate::error::Problem)))]
pub async fn put(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<NotificationChoice>,
) -> Result<Json<NotificationSettings>, ApiError> {
    checked_keys(&current, body.kinds.keys())?;
    let mut filters = match body.filters {
        Some(filters) => checked_filters(&state, Some(&current), filters).await?,
        None => settings(&state, &current).await?.filters,
    };
    // Library ids are this server's: kept apart from what is synced.
    let libraries = filters.libraries.take();
    let prefs = Prefs {
        on: body.on,
        kinds: body.kinds,
        filters,
    };
    sqlx::query("UPDATE users SET notifications = ?, notify_libraries = ? WHERE id = ?")
        .bind(serde_json::to_string(&prefs).map_err(anyhow::Error::from)?)
        .bind(
            libraries
                .map(|l| serde_json::to_string(&l))
                .transpose()
                .map_err(anyhow::Error::from)?,
        )
        .bind(current.user.id)
        .execute(&state.db)
        .await?;
    crate::sync::stamp_settings(&state, current.user.id, &["notifications"]).await?;
    Ok(Json(settings(&state, &current).await?))
}

/// A channel, as its person sees it (its secret only as `secret_set`).
#[derive(Debug, Serialize, ToSchema)]
pub struct Channel {
    pub id: i64,
    /// `telegram`, `discord`, `slack`, `email`, `ntfy`, `webhook`, `whatsapp` or `device`.
    pub kind: String,
    pub name: String,
    pub config: ChannelConfig,
    /// Its token or webhook address is saved.
    pub secret_set: bool,
    pub enabled: bool,
    /// Per notification key: on or off over the person's switch.
    pub overrides: HashMap<String, bool>,
    /// Its own choice of new titles; absent fields follow the person's.
    pub filters: Filters,
    pub last_error: Option<String>,
    pub last_ok_at: Option<String>,
    /// "This device": the device asking.
    pub this_device: bool,
}

#[derive(sqlx::FromRow)]
struct Row {
    #[sqlx(flatten)]
    channel: ChannelRow,
    last_error: Option<String>,
    last_ok_at: Option<String>,
}

fn view(row: Row, current: &CurrentUser) -> Channel {
    let c = row.channel;
    Channel {
        this_device: c.session_id == Some(current.session_id),
        id: c.id,
        kind: c.kind,
        name: c.name,
        config: serde_json::from_str(&c.config).unwrap_or_default(),
        secret_set: c.secret.is_some(),
        enabled: c.enabled,
        overrides: serde_json::from_str(&c.overrides).unwrap_or_default(),
        filters: Filters::parse(&c.filters),
        last_error: row.last_error,
        last_ok_at: row.last_ok_at,
    }
}

async fn own(state: &AppState, current: &CurrentUser, id: i64) -> Result<Row, ApiError> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT {CHANNEL_ROW}, last_error, last_ok_at FROM notification_channels WHERE id = ? AND user_id = ?")))
        .bind(id)
        .bind(current.user.id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError::NotFound)
}

/// The signed-in person's channels.
#[utoipa::path(get, path = "/me/channels", operation_id = "list_my_channels", tag = "notifications",
    responses((status = 200, body = Vec<Channel>)))]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<Channel>>, ApiError> {
    let rows: Vec<Row> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {CHANNEL_ROW}, last_error, last_ok_at FROM notification_channels WHERE user_id = ? ORDER BY id"
    )))
    .bind(current.user.id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(rows.into_iter().map(|r| view(r, &current)).collect()))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct NewChannel {
    pub kind: String,
    /// Shown on its card (default: the kind's name).
    pub name: Option<String>,
    #[serde(default)]
    pub config: ChannelConfig,
    /// The bot token (Telegram), the webhook address (Discord, Slack, Webhook) or an access
    /// token (ntfy).
    pub secret: Option<String>,
    #[serde(default)]
    pub overrides: HashMap<String, bool>,
    #[serde(default)]
    pub filters: Filters,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ChannelChange {
    pub name: Option<String>,
    pub config: Option<ChannelConfig>,
    /// Blank or absent keeps the saved one.
    pub secret: Option<String>,
    pub enabled: Option<bool>,
    pub overrides: Option<HashMap<String, bool>>,
    /// Replaces its own choice of new titles; absent keeps it.
    pub filters: Option<Filters>,
}

const KINDS: &[(&str, &str)] = &[
    ("telegram", "Telegram"),
    ("discord", "Discord"),
    ("slack", "Slack"),
    ("email", "Email"),
    ("ntfy", "ntfy"),
    ("webhook", "Webhook"),
    ("whatsapp", "WhatsApp"),
    ("device", "This device"),
];

/// An http(s) address of at most 500 characters.
fn http_url(url: &str, what: &str) -> Result<String, ApiError> {
    let url = url.trim();
    match reqwest::Url::parse(url) {
        Ok(parsed)
            if url.len() <= 500
                && matches!(parsed.scheme(), "http" | "https")
                && parsed.host().is_some() =>
        {
            Ok(url.to_owned())
        }
        _ => Err(ApiError::BadRequest(format!(
            "{what} must be an http:// or https:// address"
        ))),
    }
}

/// A phone number in international format (`+41 79 123 45 67`, `0041…`) as its digits.
pub fn phone_digits(phone: &str) -> Option<String> {
    let phone = phone.trim();
    let rest = phone
        .strip_prefix('+')
        .or_else(|| phone.strip_prefix("00"))?;
    let digits: String = rest
        .chars()
        .filter(|c| !matches!(c, ' ' | '-' | '.' | '(' | ')'))
        .collect();
    let fine = (8..=15).contains(&digits.len())
        && digits.chars().all(|c| c.is_ascii_digit())
        && !digits.starts_with('0');
    fine.then_some(digits)
}

/// The channel's settings, checked for its kind (only its own fields are kept); a server
/// channel's WhatsApp is a group, a person's a phone number.
fn checked_config(
    kind: &str,
    config: ChannelConfig,
    server: bool,
) -> Result<ChannelConfig, ApiError> {
    let bad = |m: &str| Err(ApiError::BadRequest(m.into()));
    let field = |v: Option<String>| v.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty());
    match kind {
        "telegram" => {
            let chat = field(config.chat_id).unwrap_or_default();
            let fine = (1..=64).contains(&chat.len())
                && (chat
                    .strip_prefix('-')
                    .unwrap_or(&chat)
                    .chars()
                    .all(|c| c.is_ascii_digit())
                    || chat.starts_with('@')
                        && chat[1..]
                            .chars()
                            .all(|c| c.is_ascii_alphanumeric() || c == '_'));
            if !fine {
                return bad("the chat id is a number (like 123456789) or @channelname");
            }
            Ok(ChannelConfig {
                chat_id: Some(chat),
                ..Default::default()
            })
        }
        "email" => {
            let address = field(config.address).unwrap_or_default();
            if address.len() > 254
                || channels::message("a@example.com", &address, "t", "b", None).is_err()
            {
                return bad("the email address isn't valid");
            }
            Ok(ChannelConfig {
                address: Some(address),
                ..Default::default()
            })
        }
        "ntfy" => {
            let topic = field(config.topic).unwrap_or_default();
            if !(1..=64).contains(&topic.len())
                || !topic
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
            {
                return bad("the topic is 1 to 64 letters, digits, - or _");
            }
            let server = field(config.server)
                .map(|s| http_url(&s, "the ntfy server"))
                .transpose()?;
            Ok(ChannelConfig {
                topic: Some(topic),
                server: server.map(|s| s.trim_end_matches('/').to_owned()),
                ..Default::default()
            })
        }
        "whatsapp" if server => {
            let group = field(config.group).unwrap_or_default();
            let fine = group.len() <= 64
                && group.strip_suffix("@g.us").is_some_and(|id| {
                    !id.is_empty() && id.chars().all(|c| c.is_ascii_digit() || c == '-')
                });
            if !fine {
                return bad("pick one of the linked number's groups");
            }
            Ok(ChannelConfig {
                group: Some(group),
                ..Default::default()
            })
        }
        "whatsapp" => {
            let Some(phone) = field(config.phone).as_deref().and_then(phone_digits) else {
                return bad("the phone number is in international format, like +41 79 123 45 67");
            };
            Ok(ChannelConfig {
                phone: Some(format!("+{phone}")),
                ..Default::default()
            })
        }
        _ => Ok(ChannelConfig::default()),
    }
}

/// The secret, checked for its kind, sealed; `None` when blank.
fn sealed_secret(
    state: &AppState,
    kind: &str,
    secret: Option<&str>,
) -> Result<Option<String>, ApiError> {
    let Some(secret) = secret.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let secret = match kind {
        "discord" | "slack" | "webhook" => http_url(secret, "the webhook")?,
        "telegram" | "ntfy" if secret.len() <= 200 && !secret.contains(char::is_whitespace) => {
            secret.to_owned()
        }
        "telegram" | "ntfy" => return Err(ApiError::BadRequest("the token isn't valid".into())),
        _ => return Ok(None),
    };
    Ok(Some(
        state
            .shares
            .secrets
            .seal(&secret)
            .map_err(anyhow::Error::from)?,
    ))
}

fn checked_name(name: Option<String>, kind: &str) -> Result<String, ApiError> {
    let name = name.map(|n| n.trim().to_owned()).filter(|n| !n.is_empty());
    let name = name.unwrap_or_else(|| {
        KINDS
            .iter()
            .find(|(k, _)| *k == kind)
            .map_or("Channel", |(_, n)| n)
            .to_owned()
    });
    if name.chars().count() > 60 {
        return Err(ApiError::BadRequest(
            "the name is at most 60 characters".into(),
        ));
    }
    Ok(name)
}

/// A known channel kind; "this device" only for a person.
fn checked_kind(kind: &str, server: bool) -> Result<(), ApiError> {
    if KINDS.iter().any(|(k, _)| *k == kind) && !(server && kind == "device") {
        return Ok(());
    }
    Err(ApiError::BadRequest(format!(
        "unknown channel kind: {kind}"
    )))
}

/// A Telegram, Discord, Slack or webhook channel needs its token or address; email, the server's
/// email set up; WhatsApp, a number linked.
async fn needs(state: &AppState, kind: &str, secret: &Option<String>) -> Result<(), ApiError> {
    if matches!(kind, "telegram" | "discord" | "slack" | "webhook") && secret.is_none() {
        return Err(ApiError::BadRequest(
            if kind == "telegram" {
                "the bot token is missing"
            } else {
                "the webhook address is missing"
            }
            .into(),
        ));
    }
    if kind == "whatsapp" && !state.whatsapp.linked() {
        return Err(ApiError::BadRequest(
            "the server has no WhatsApp number linked: ask an admin".into(),
        ));
    }
    if kind == "email" && channels::smtp(state).await?.is_none() {
        return Err(ApiError::BadRequest(
            "the server's email isn't set up: ask an admin".into(),
        ));
    }
    Ok(())
}

/// Adds a channel. "This device" is tied to the device asking (one per device).
#[utoipa::path(post, path = "/me/channels", operation_id = "create_my_channel", tag = "notifications",
    request_body = NewChannel,
    responses((status = 201, body = Channel), (status = 400, body = crate::error::Problem)))]
pub async fn create(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<NewChannel>,
) -> Result<(StatusCode, Json<Channel>), ApiError> {
    let kind = body.kind.as_str();
    checked_kind(kind, false)?;
    checked_keys(&current, body.overrides.keys())?;
    let name = checked_name(body.name, kind)?;
    let config = checked_config(kind, body.config, false)?;
    checked_reach(
        &state,
        current.is_admin(),
        kind,
        body.secret.as_deref(),
        Some(&config),
    )
    .await?;
    let filters = checked_filters(&state, Some(&current), body.filters).await?;
    let secret = sealed_secret(&state, kind, body.secret.as_deref())?;
    needs(&state, kind, &secret).await?;
    let session = if kind == "device" {
        if current.scope.is_some() {
            return Err(ApiError::BadRequest(
                "only an app on a device can add itself".into(),
            ));
        }
        sqlx::query("DELETE FROM notification_channels WHERE session_id = ?")
            .bind(current.session_id)
            .execute(&state.db)
            .await?;
        Some(current.session_id)
    } else {
        None
    };
    let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO notification_channels (user_id, kind, name, config, secret, session_id, overrides, filters, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, {NOW}) RETURNING id"
    )))
    .bind(current.user.id)
    .bind(kind)
    .bind(name)
    .bind(serde_json::to_string(&config).map_err(anyhow::Error::from)?)
    .bind(secret)
    .bind(session)
    .bind(serde_json::to_string(&body.overrides).map_err(anyhow::Error::from)?)
    .bind(serde_json::to_string(&filters).map_err(anyhow::Error::from)?)
    .fetch_one(&state.db)
    .await?;
    Ok((
        StatusCode::CREATED,
        Json(view(own(&state, &current, id).await?, &current)),
    ))
}

/// Changes one of the person's channels.
#[utoipa::path(patch, path = "/me/channels/{id}", operation_id = "update_my_channel", tag = "notifications",
    params(("id" = i64, Path)), request_body = ChannelChange,
    responses((status = 200, body = Channel), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn update(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<ChannelChange>,
) -> Result<Json<Channel>, ApiError> {
    let row = own(&state, &current, id).await?;
    let kind = row.channel.kind.clone();
    let name = body
        .name
        .map(|n| checked_name(Some(n), &kind))
        .transpose()?;
    let config = body
        .config
        .map(|c| checked_config(&kind, c, false))
        .transpose()?;
    checked_reach(
        &state,
        current.is_admin(),
        &kind,
        body.secret.as_deref(),
        config.as_ref(),
    )
    .await?;
    let secret = sealed_secret(&state, &kind, body.secret.as_deref())?;
    if let Some(overrides) = &body.overrides {
        checked_keys(&current, overrides.keys())?;
    }
    let filters = match body.filters {
        Some(f) => Some(checked_filters(&state, Some(&current), f).await?),
        None => None,
    };
    sqlx::query(
        "UPDATE notification_channels SET name = coalesce(?, name), config = coalesce(?, config),
           secret = coalesce(?, secret), enabled = coalesce(?, enabled), overrides = coalesce(?, overrides),
           filters = coalesce(?, filters)
         WHERE id = ?",
    )
    .bind(name)
    .bind(config.map(|c| serde_json::to_string(&c)).transpose().map_err(anyhow::Error::from)?)
    .bind(secret)
    .bind(body.enabled)
    .bind(body.overrides.map(|o| serde_json::to_string(&o)).transpose().map_err(anyhow::Error::from)?)
    .bind(filters.map(|f| serde_json::to_string(&f)).transpose().map_err(anyhow::Error::from)?)
    .bind(id)
    .execute(&state.db)
    .await?;
    Ok(Json(view(own(&state, &current, id).await?, &current)))
}

/// Removes one of the person's channels.
#[utoipa::path(delete, path = "/me/channels/{id}", operation_id = "delete_my_channel", tag = "notifications",
    params(("id" = i64, Path)), responses((status = 204), (status = 404, body = crate::error::Problem)))]
pub async fn delete(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    own(&state, &current, id).await?;
    sqlx::query("DELETE FROM notification_channels WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Serialize, ToSchema)]
pub struct DeliveryTest {
    pub ok: bool,
    pub error: Option<String>,
}

/// The titles added last (that `who` may see), pictured in a test message as new titles would be.
async fn latest_titles(state: &AppState, who: Option<&CurrentUser>) -> Result<Vec<i64>, ApiError> {
    let visible = who.map_or_else(|| "1".to_owned(), |u| crate::library::item_visible("i", u));
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT i.id FROM items i WHERE i.parent_id IS NULL AND i.kind IN ('movie', 'show', 'album')
           AND {visible} ORDER BY i.id DESC LIMIT 6"
    )))
    .fetch_all(&state.db)
    .await?)
}

/// Sends a test message on one of the person's channels, now: with a preview of the latest titles.
#[utoipa::path(post, path = "/me/channels/{id}/test", operation_id = "test_my_channel", tag = "notifications",
    params(("id" = i64, Path)), responses((status = 200, body = DeliveryTest), (status = 404, body = crate::error::Problem)))]
pub async fn test(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<DeliveryTest>, ApiError> {
    let mut row = own(&state, &current, id).await?;
    row.channel.local_ok = current.is_admin();
    if row.channel.kind == "device"
        && !row
            .channel
            .session_id
            .is_some_and(|s| state.events.is_open(s))
    {
        let outcome = Err("No app open on this device".to_string());
        notify::keep_outcome(&state, Table::People, id, &outcome).await;
        return Ok(Json(DeliveryTest {
            ok: false,
            error: outcome.err(),
        }));
    }
    let latest = latest_titles(&state, Some(&current)).await?;
    let notice = Notice {
        key: "test",
        audience: Audience::Users(vec![]),
        title: "Test from Lithium".into(),
        body: format!("Notifications reach you here ({}).", row.channel.name),
        link: Some("/settings/notifications".into()),
        item: None,
        library: None,
        emoji: notify::emoji("test"),
        image: notify::preview::picture(&state, &latest).await,
        pictures: latest,
        listing: None,
    };
    let outcome = channels::deliver(&state, &row.channel, &notice).await;
    notify::keep_outcome(&state, Table::People, id, &outcome).await;
    Ok(Json(DeliveryTest {
        ok: outcome.is_ok(),
        error: outcome.err(),
    }))
}

/// The server's email settings, for admins (the password only as `password_set`).
#[derive(Debug, Serialize, ToSchema)]
pub struct EmailSettings {
    pub smtp: Option<Smtp>,
    pub password_set: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct EmailChange {
    pub smtp: Smtp,
    /// Absent keeps the saved password; empty removes it.
    pub password: Option<String>,
}

#[utoipa::path(get, path = "/server/email", operation_id = "get_server_email", tag = "notifications",
    responses((status = 200, body = EmailSettings), (status = 403, body = crate::error::Problem)))]
pub async fn get_email(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<EmailSettings>, ApiError> {
    Ok(Json(EmailSettings {
        smtp: channels::smtp(&state).await?,
        password_set: channels::smtp_password_set(&state).await?,
    }))
}

#[utoipa::path(put, path = "/server/email", operation_id = "put_server_email", tag = "notifications",
    request_body = EmailChange,
    responses((status = 200, body = EmailSettings), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn put_email(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiJson(mut body): ApiJson<EmailChange>,
) -> Result<Json<EmailSettings>, ApiError> {
    let smtp = &mut body.smtp;
    smtp.host = smtp.host.trim().to_owned();
    smtp.from = smtp.from.trim().to_owned();
    smtp.user = smtp
        .user
        .as_ref()
        .map(|u| u.trim().to_owned())
        .filter(|u| !u.is_empty());
    if smtp.security.is_empty() {
        smtp.security = "starttls".into();
    }
    let host_ok = (1..=253).contains(&smtp.host.len())
        && smtp
            .host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || ".-:[]".contains(c));
    if !host_ok {
        return Err(ApiError::BadRequest(
            "the SMTP server isn't a host name or address".into(),
        ));
    }
    if smtp.port == 0 {
        return Err(ApiError::BadRequest("the port is 1 to 65535".into()));
    }
    if !matches!(smtp.security.as_str(), "starttls" | "tls" | "none") {
        return Err(ApiError::BadRequest(
            "security is starttls, tls or none".into(),
        ));
    }
    if smtp.from.len() > 254
        || channels::message(&smtp.from, "a@example.com", "t", "b", None).is_err()
    {
        return Err(ApiError::BadRequest(
            "the sender address isn't valid".into(),
        ));
    }
    if smtp.user.as_ref().is_some_and(|u| u.len() > 254)
        || body.password.as_ref().is_some_and(|p| p.len() > 500)
    {
        return Err(ApiError::BadRequest(
            "the user or password is too long".into(),
        ));
    }
    channels::save_smtp(&state, smtp, body.password.as_deref()).await?;
    get_email(State(state), Admin(current)).await
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct EmailTest {
    /// Where to send the test.
    pub to: String,
}

/// Sends a test email through the saved settings.
#[utoipa::path(post, path = "/server/email/test", operation_id = "test_server_email", tag = "notifications",
    request_body = EmailTest,
    responses((status = 200, body = DeliveryTest), (status = 403, body = crate::error::Problem)))]
pub async fn test_email(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<EmailTest>,
) -> Result<Json<DeliveryTest>, ApiError> {
    let outcome = channels::email(
        &state,
        body.to.trim(),
        "Test from Lithium",
        "The server's email works.",
        None,
    )
    .await;
    Ok(Json(DeliveryTest {
        ok: outcome.is_ok(),
        error: outcome.err(),
    }))
}

/// A notification a server channel can carry.
#[derive(Debug, Serialize, ToSchema)]
pub struct ServerKind {
    pub key: String,
    /// News for admins (requests, downloads, problems, updates).
    pub admin: bool,
    /// On for a new channel.
    pub default: bool,
}

/// One of the server's channels, as admins see it (its secret only as `secret_set`).
#[derive(Debug, Serialize, ToSchema)]
pub struct ServerChannel {
    pub id: i64,
    /// `telegram`, `discord`, `slack`, `email`, `ntfy`, `webhook` or `whatsapp`.
    pub kind: String,
    pub name: String,
    pub config: ChannelConfig,
    /// Its token or webhook address is saved.
    pub secret_set: bool,
    pub enabled: bool,
    /// The notifications it carries.
    pub kinds: Vec<String>,
    /// The libraries it is told about; empty = every library.
    pub libraries: Vec<i64>,
    /// Genres to skip and what counts as new (its libraries are above).
    pub filters: Filters,
    pub last_error: Option<String>,
    pub last_ok_at: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ServerChannels {
    /// What a server channel can carry, in order.
    pub kinds: Vec<ServerKind>,
    pub channels: Vec<ServerChannel>,
}

#[derive(sqlx::FromRow)]
struct ServerRow {
    #[sqlx(flatten)]
    channel: ServerChannelRow,
    last_error: Option<String>,
    last_ok_at: Option<String>,
}

fn server_view(row: ServerRow) -> ServerChannel {
    let c = row.channel;
    ServerChannel {
        id: c.id,
        kind: c.kind,
        name: c.name,
        config: serde_json::from_str(&c.config).unwrap_or_default(),
        secret_set: c.secret.is_some(),
        enabled: c.enabled,
        kinds: serde_json::from_str(&c.kinds).unwrap_or_default(),
        libraries: c
            .libraries
            .and_then(|l| serde_json::from_str(&l).ok())
            .unwrap_or_default(),
        filters: Filters::parse(&c.filters),
        last_error: row.last_error,
        last_ok_at: row.last_ok_at,
    }
}

/// A server channel's genres to skip and what counts as new, as stored (libraries have their
/// own column).
async fn server_filters(state: &AppState, filters: Filters) -> Result<String, ApiError> {
    let filters = Filters {
        libraries: None,
        ..checked_filters(state, None, filters).await?
    };
    Ok(serde_json::to_string(&filters).map_err(anyhow::Error::from)?)
}

async fn server_channel(state: &AppState, id: i64) -> Result<ServerRow, ApiError> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {SERVER_CHANNEL_ROW}, last_error, last_ok_at FROM server_channels WHERE id = ?"
    )))
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)
}

/// Keys a server channel may carry, as stored (catalog order, no repeats).
fn server_keys(keys: &[String]) -> Result<String, ApiError> {
    if let Some(bad) = keys
        .iter()
        .find(|k| !notify::kind(k).is_some_and(|k| k.server))
    {
        return Err(ApiError::BadRequest(format!(
            "a server channel can't carry {bad}"
        )));
    }
    let kept: Vec<&str> = CATALOG
        .iter()
        .filter(|k| keys.iter().any(|key| key == k.key))
        .map(|k| k.key)
        .collect();
    Ok(serde_json::to_string(&kept).map_err(anyhow::Error::from)?)
}

/// Library ids as stored: `None` (every library) when empty; each must exist.
async fn server_libraries(state: &AppState, ids: &[i64]) -> Result<Option<String>, ApiError> {
    if ids.is_empty() {
        return Ok(None);
    }
    for id in ids {
        let known: i64 = sqlx::query_scalar("SELECT count(*) FROM libraries WHERE id = ?")
            .bind(id)
            .fetch_one(&state.db)
            .await?;
        if known == 0 {
            return Err(ApiError::BadRequest(format!("no library {id}")));
        }
    }
    let mut ids = ids.to_vec();
    ids.sort_unstable();
    ids.dedup();
    Ok(Some(
        serde_json::to_string(&ids).map_err(anyhow::Error::from)?,
    ))
}

/// The server's channels, for admins.
#[utoipa::path(get, path = "/server/channels", operation_id = "list_server_channels", tag = "notifications",
    responses((status = 200, body = ServerChannels), (status = 403, body = crate::error::Problem)))]
pub async fn list_server(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<ServerChannels>, ApiError> {
    let rows: Vec<ServerRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {SERVER_CHANNEL_ROW}, last_error, last_ok_at FROM server_channels ORDER BY id"
    )))
    .fetch_all(&state.db)
    .await?;
    Ok(Json(ServerChannels {
        kinds: CATALOG
            .iter()
            .filter(|k| k.server)
            .map(|k| ServerKind {
                key: k.key.into(),
                admin: k.admin,
                default: !k.admin,
            })
            .collect(),
        channels: rows.into_iter().map(server_view).collect(),
    }))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct NewServerChannel {
    /// Any channel kind but `device`.
    pub kind: String,
    /// Shown on its card (default: the kind's name).
    pub name: Option<String>,
    #[serde(default)]
    pub config: ChannelConfig,
    /// The bot token (Telegram), the webhook address (Discord, Slack, Webhook) or an access
    /// token (ntfy).
    pub secret: Option<String>,
    /// The notifications it carries (absent: new in libraries, new episodes, request available).
    pub kinds: Option<Vec<String>>,
    /// The libraries it is told about; absent or empty = every library.
    #[serde(default)]
    pub libraries: Vec<i64>,
    /// Genres to skip and what counts as new (`libraries` is ignored here).
    #[serde(default)]
    pub filters: Filters,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ServerChannelChange {
    pub name: Option<String>,
    pub config: Option<ChannelConfig>,
    /// Blank or absent keeps the saved one.
    pub secret: Option<String>,
    pub enabled: Option<bool>,
    pub kinds: Option<Vec<String>>,
    /// Empty = every library; absent keeps the saved choice.
    pub libraries: Option<Vec<i64>>,
    /// Genres to skip and what counts as new; absent keeps them.
    pub filters: Option<Filters>,
}

/// Adds a server channel.
#[utoipa::path(post, path = "/server/channels", operation_id = "create_server_channel", tag = "notifications",
    request_body = NewServerChannel,
    responses((status = 201, body = ServerChannel), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn create_server(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<NewServerChannel>,
) -> Result<(StatusCode, Json<ServerChannel>), ApiError> {
    let kind = body.kind.as_str();
    checked_kind(kind, true)?;
    let name = checked_name(body.name, kind)?;
    let config = checked_config(kind, body.config, true)?;
    let secret = sealed_secret(&state, kind, body.secret.as_deref())?;
    needs(&state, kind, &secret).await?;
    let kinds = match body.kinds {
        Some(keys) => server_keys(&keys)?,
        None => server_keys(
            &CATALOG
                .iter()
                .filter(|k| k.server && !k.admin)
                .map(|k| k.key.to_string())
                .collect::<Vec<_>>(),
        )?,
    };
    let libraries = server_libraries(&state, &body.libraries).await?;
    let filters = server_filters(&state, body.filters).await?;
    let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO server_channels (kind, name, config, secret, kinds, libraries, filters, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, {NOW}) RETURNING id"
    )))
    .bind(kind)
    .bind(name)
    .bind(serde_json::to_string(&config).map_err(anyhow::Error::from)?)
    .bind(secret)
    .bind(kinds)
    .bind(libraries)
    .bind(filters)
    .fetch_one(&state.db)
    .await?;
    Ok((
        StatusCode::CREATED,
        Json(server_view(server_channel(&state, id).await?)),
    ))
}

/// Changes a server channel.
#[utoipa::path(patch, path = "/server/channels/{id}", operation_id = "update_server_channel", tag = "notifications",
    params(("id" = i64, Path)), request_body = ServerChannelChange,
    responses((status = 200, body = ServerChannel), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn update_server(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<ServerChannelChange>,
) -> Result<Json<ServerChannel>, ApiError> {
    let row = server_channel(&state, id).await?;
    let kind = row.channel.kind.clone();
    let name = body
        .name
        .map(|n| checked_name(Some(n), &kind))
        .transpose()?;
    let config = body
        .config
        .map(|c| checked_config(&kind, c, true))
        .transpose()?;
    let secret = sealed_secret(&state, &kind, body.secret.as_deref())?;
    let kinds = body.kinds.as_deref().map(server_keys).transpose()?;
    let libraries = match &body.libraries {
        Some(ids) => Some(server_libraries(&state, ids).await?),
        None => None,
    };
    let filters = match body.filters {
        Some(f) => Some(server_filters(&state, f).await?),
        None => None,
    };
    sqlx::query(
        "UPDATE server_channels SET name = coalesce(?, name), config = coalesce(?, config),
           secret = coalesce(?, secret), enabled = coalesce(?, enabled), kinds = coalesce(?, kinds),
           libraries = CASE WHEN ? THEN ? ELSE libraries END, filters = coalesce(?, filters)
         WHERE id = ?",
    )
    .bind(name)
    .bind(
        config
            .map(|c| serde_json::to_string(&c))
            .transpose()
            .map_err(anyhow::Error::from)?,
    )
    .bind(secret)
    .bind(body.enabled)
    .bind(kinds)
    .bind(libraries.is_some())
    .bind(libraries.flatten())
    .bind(filters)
    .bind(id)
    .execute(&state.db)
    .await?;
    Ok(Json(server_view(server_channel(&state, id).await?)))
}

/// Removes a server channel.
#[utoipa::path(delete, path = "/server/channels/{id}", operation_id = "delete_server_channel", tag = "notifications",
    params(("id" = i64, Path)), responses((status = 204), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn delete_server(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    server_channel(&state, id).await?;
    sqlx::query("DELETE FROM server_channels WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Sends a test message on a server channel, now.
#[utoipa::path(post, path = "/server/channels/{id}/test", operation_id = "test_server_channel", tag = "notifications",
    params(("id" = i64, Path)), responses((status = 200, body = DeliveryTest), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn test_server(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<DeliveryTest>, ApiError> {
    let row = server_channel(&state, id).await?;
    let latest = latest_titles(&state, None).await?;
    let notice = Notice {
        key: "test",
        audience: Audience::Server,
        title: "Test from Lithium".into(),
        body: format!("The server's notifications reach {}.", row.channel.name),
        link: None,
        item: None,
        library: None,
        emoji: notify::emoji("test"),
        image: notify::preview::picture(&state, &latest).await,
        pictures: latest,
        listing: None,
    };
    let outcome = channels::deliver(&state, &row.channel.channel(), &notice).await;
    notify::keep_outcome(&state, Table::Server, id, &outcome).await;
    Ok(Json(DeliveryTest {
        ok: outcome.is_ok(),
        error: outcome.err(),
    }))
}

/// The server's linked WhatsApp number (admins).
#[utoipa::path(get, path = "/server/whatsapp", operation_id = "get_server_whatsapp", tag = "notifications",
    responses((status = 200, body = WhatsAppStatus), (status = 403, body = crate::error::Problem)))]
pub async fn get_whatsapp(State(state): State<AppState>, _: Admin) -> Json<WhatsAppStatus> {
    Json(state.whatsapp.status())
}

#[derive(Debug, Default, Deserialize, ToSchema)]
pub struct WhatsAppLink {
    /// The number to link, international format: WhatsApp then gives a pairing code to type
    /// on the phone. Absent: a QR code to scan.
    pub phone: Option<String>,
}

/// Starts linking a WhatsApp number; the status then holds the QR code or the pairing code.
#[utoipa::path(post, path = "/server/whatsapp/link", operation_id = "link_server_whatsapp", tag = "notifications",
    request_body = WhatsAppLink,
    responses((status = 200, body = WhatsAppStatus), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem), (status = 409, body = crate::error::Problem)))]
pub async fn link_whatsapp(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<WhatsAppLink>,
) -> Result<Json<WhatsAppStatus>, ApiError> {
    let phone = match body
        .phone
        .as_deref()
        .map(str::trim)
        .filter(|p| !p.is_empty())
    {
        Some(phone) => Some(phone_digits(phone).ok_or_else(|| {
            ApiError::BadRequest(
                "the phone number is in international format, like +41 79 123 45 67".into(),
            )
        })?),
        None => None,
    };
    if state.whatsapp.linked() {
        return Err(ApiError::Conflict(
            "a number is already linked: unlink it first".into(),
        ));
    }
    state
        .whatsapp
        .link(phone)
        .await
        .map_err(ApiError::BadRequest)?;
    Ok(Json(state.whatsapp.status()))
}

/// Unlinks the WhatsApp number: the server logs out and forgets the session.
#[utoipa::path(delete, path = "/server/whatsapp", operation_id = "unlink_server_whatsapp", tag = "notifications",
    responses((status = 204), (status = 403, body = crate::error::Problem)))]
pub async fn unlink_whatsapp(State(state): State<AppState>, _: Admin) -> StatusCode {
    state.whatsapp.unlink().await;
    StatusCode::NO_CONTENT
}

/// The linked number's groups, for a server channel to post in.
#[utoipa::path(get, path = "/server/whatsapp/groups", operation_id = "list_server_whatsapp_groups", tag = "notifications",
    responses((status = 200, body = Vec<WhatsAppGroup>), (status = 403, body = crate::error::Problem), (status = 409, body = crate::error::Problem)))]
pub async fn whatsapp_groups(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<Vec<WhatsAppGroup>>, ApiError> {
    state
        .whatsapp
        .groups()
        .await
        .map(Json)
        .map_err(ApiError::Conflict)
}
