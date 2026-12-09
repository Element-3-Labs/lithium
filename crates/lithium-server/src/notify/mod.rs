//! Notifications: what a person can be told, their switches, their channels, and delivery.
//!
//! Callers build the words ([`Notice`]) and call [`send`]; this module picks who gets it on
//! which channel ([`wants`]) and delivers in the background, keeping each channel's last error.

pub mod channels;
mod email;
pub mod preview;
pub mod sources;
pub mod whatsapp;

use std::collections::HashMap;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::AppState;
use crate::auth::{CurrentUser, NOW, Role, USER_COLUMNS, User};

/// One notification a person can get.
pub struct Kind {
    pub key: &'static str,
    /// Only admins get it.
    pub admin: bool,
    /// On until the person says otherwise.
    pub default: bool,
    /// A server channel may carry it (not the personal ones); on for a new one unless `admin`.
    pub server: bool,
}

/// Every notification, in the order the settings list them.
pub const CATALOG: &[Kind] = &[
    Kind {
        key: "request.decided",
        server: false,
        admin: false,
        default: true,
    },
    Kind {
        key: "request.available",
        server: true,
        admin: false,
        default: true,
    },
    Kind {
        key: "episode.new",
        server: true,
        admin: false,
        default: true,
    },
    Kind {
        key: "library.new",
        server: true,
        admin: false,
        default: true,
    },
    Kind {
        key: "shared.with_you",
        server: false,
        admin: false,
        default: true,
    },
    Kind {
        key: "request.new",
        server: true,
        admin: true,
        default: true,
    },
    Kind {
        key: "download.done",
        server: true,
        admin: true,
        default: true,
    },
    Kind {
        key: "download.failed",
        server: true,
        admin: true,
        default: true,
    },
    Kind {
        key: "server.problem",
        server: true,
        admin: true,
        default: true,
    },
    Kind {
        key: "update.available",
        server: true,
        admin: true,
        default: true,
    },
];

pub fn kind(key: &str) -> Option<&'static Kind> {
    CATALOG.iter().find(|k| k.key == key)
}

/// A person's switches: the main one, and per notification (absent = its default).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Prefs {
    pub on: bool,
    #[serde(default)]
    pub kinds: HashMap<String, bool>,
}

impl Default for Prefs {
    fn default() -> Self {
        Self {
            on: true,
            kinds: HashMap::new(),
        }
    }
}

impl Prefs {
    pub fn parse(saved: Option<&str>) -> Self {
        saved
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or_default()
    }
    /// The person's switch for `key`.
    pub fn enabled(&self, kind: &Kind) -> bool {
        self.kinds.get(kind.key).copied().unwrap_or(kind.default)
    }
}

/// Whether notification `key` goes to a channel (`enabled`, with its `overrides`) of a person
/// with `prefs`, an admin or not.
pub fn wants(
    prefs: &Prefs,
    enabled: bool,
    overrides: &HashMap<String, bool>,
    key: &str,
    is_admin: bool,
) -> bool {
    let Some(kind) = kind(key) else { return false };
    prefs.on
        && enabled
        && (!kind.admin || is_admin)
        && overrides
            .get(key)
            .copied()
            .unwrap_or_else(|| prefs.enabled(kind))
}

/// Who a notice is for. Server channels get `Admins`, `Everyone` and `Server` notices (as they
/// chose), never `Users` ones.
pub enum Audience {
    Users(Vec<i64>),
    Admins,
    Everyone,
    /// Only the server's channels: the public twin of personal notices.
    Server,
}

/// A notification, worded.
pub struct Notice {
    pub key: &'static str,
    pub audience: Audience,
    pub title: String,
    pub body: String,
    /// A path in Lithium (`/title/…`), made absolute where the channel needs it.
    pub link: Option<String>,
    /// Told only to those who may see this item…
    pub item: Option<i64>,
    /// …or this library.
    pub library: Option<i64>,
    /// Put before the title on chat channels, ntfy and email subjects.
    pub emoji: &'static str,
    /// The titles to picture: one poster, or a preview of the first four.
    pub pictures: Vec<i64>,
    /// The picture, made once before delivery (see [`preview::picture`]).
    pub image: Option<Vec<u8>>,
}

impl Notice {
    /// The title with its emoji, as chat channels show it.
    pub fn heading(&self) -> String {
        if self.emoji.is_empty() {
            self.title.clone()
        } else {
            format!("{} {}", self.emoji, self.title)
        }
    }
}

/// The emoji for a notification kind (`library.new` picks by library, see `sources`).
pub fn emoji(key: &str) -> &'static str {
    match key {
        "library.new" => "🆕",
        "episode.new" => "📺",
        "request.available" => "🎉",
        "request.decided" => "📬",
        "request.new" => "🙋",
        "download.done" => "✅",
        "download.failed" | "download.stalled" => "⚠️",
        "shared.with_you" => "🔗",
        "update.available" => "🆕",
        "server.problem" => "🩺",
        "test" => "🔔",
        _ => "",
    }
}

/// Where deliveries go (tests point them at a local receiver) and how they retry.
pub struct Notifier {
    pub http: reqwest::Client,
    pub telegram_api: String,
    pub ntfy_server: String,
    pub update_feed: String,
    pub retry_after: Duration,
}

impl Default for Notifier {
    fn default() -> Self {
        Self {
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(10))
                .build()
                .unwrap_or_default(),
            telegram_api: "https://api.telegram.org".into(),
            ntfy_server: "https://ntfy.sh".into(),
            update_feed:
                "https://github.com/Element-3-Labs/lithium/releases/latest/download/latest.json"
                    .into(),
            retry_after: Duration::from_secs(30),
        }
    }
}

/// A channel as stored.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct ChannelRow {
    pub id: i64,
    pub user_id: i64,
    pub kind: String,
    pub name: String,
    pub config: String,
    pub secret: Option<String>,
    pub session_id: Option<i64>,
    pub enabled: bool,
    pub overrides: String,
}

pub const CHANNEL_ROW: &str =
    "id, user_id, kind, name, config, secret, session_id, enabled, overrides";

/// Where a channel is kept: a person's, or the server's.
#[derive(Debug, Clone, Copy)]
pub enum Table {
    People,
    Server,
}

impl Table {
    fn name(self) -> &'static str {
        match self {
            Table::People => "notification_channels",
            Table::Server => "server_channels",
        }
    }
}

/// A server channel as stored.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct ServerChannelRow {
    pub id: i64,
    pub kind: String,
    pub name: String,
    pub config: String,
    pub secret: Option<String>,
    pub enabled: bool,
    /// JSON array of notification keys.
    pub kinds: String,
    /// JSON array of library ids; `None` = every library.
    pub libraries: Option<String>,
}

pub const SERVER_CHANNEL_ROW: &str = "id, kind, name, config, secret, enabled, kinds, libraries";

impl ServerChannelRow {
    /// As a channel to deliver on (it has no person, session or overrides).
    pub fn channel(&self) -> ChannelRow {
        ChannelRow {
            id: self.id,
            user_id: 0,
            kind: self.kind.clone(),
            name: self.name.clone(),
            config: self.config.clone(),
            secret: self.secret.clone(),
            session_id: None,
            enabled: self.enabled,
            overrides: "{}".into(),
        }
    }

    /// Whether it carries `key` about `library` (`None`: not about one library).
    pub fn wants(&self, key: &str, library: Option<i64>) -> bool {
        let kinds: Vec<String> = serde_json::from_str(&self.kinds).unwrap_or_default();
        let libraries: Option<Vec<i64>> = self
            .libraries
            .as_deref()
            .and_then(|l| serde_json::from_str(l).ok());
        self.enabled
            && kind(key).is_some_and(|k| k.server)
            && kinds.iter().any(|k| k == key)
            && match (libraries, library) {
                (Some(only), Some(library)) => only.contains(&library),
                _ => true,
            }
    }
}

/// The person `id` as a signed-in user, to ask what they may see.
async fn as_user(state: &AppState, id: i64) -> sqlx::Result<Option<CurrentUser>> {
    let user: Option<User> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {USER_COLUMNS} FROM users WHERE users.id = ?"
    )))
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    Ok(user.map(|user| CurrentUser {
        user,
        session_id: 0,
        scope: None,
    }))
}

/// Whether `user` may see what `notice` is about.
async fn may_see(state: &AppState, user: &CurrentUser, notice: &Notice) -> sqlx::Result<bool> {
    if let Some(item) = notice.item {
        let sql = format!(
            "SELECT count(*) FROM items i WHERE i.id = ? AND {}",
            crate::library::item_visible("i", user)
        );
        return Ok(sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(sql))
            .bind(item)
            .fetch_one(&state.db)
            .await?
            > 0);
    }
    if let Some(library) = notice.library {
        let sql = format!(
            "SELECT count(*) FROM libraries l WHERE l.id = ? AND {}",
            crate::library::library_access("l.id", user)
        );
        return Ok(sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(sql))
            .bind(library)
            .fetch_one(&state.db)
            .await?
            > 0);
    }
    Ok(true)
}

/// Delivers `notice` to every channel that wants it, in the background.
pub async fn send(state: &AppState, notice: Notice) {
    if let Err(e) = route(state, notice).await {
        tracing::warn!(error = %e, "notification not sent");
    }
}

async fn route(state: &AppState, mut notice: Notice) -> sqlx::Result<()> {
    let people: Vec<(i64, Role, Option<String>)> = match &notice.audience {
        Audience::Users(ids) if ids.is_empty() => return Ok(()),
        Audience::Users(ids) => {
            let marks = vec!["?"; ids.len()].join(",");
            let sql = format!("SELECT id, role, notifications FROM users WHERE id IN ({marks})");
            let mut query = sqlx::query_as(sqlx::AssertSqlSafe(sql));
            for id in ids {
                query = query.bind(id);
            }
            query.fetch_all(&state.db).await?
        }
        Audience::Admins => {
            sqlx::query_as(
                "SELECT id, role, notifications FROM users WHERE role IN ('owner', 'admin')",
            )
            .fetch_all(&state.db)
            .await?
        }
        Audience::Everyone => {
            sqlx::query_as("SELECT id, role, notifications FROM users")
                .fetch_all(&state.db)
                .await?
        }
        Audience::Server => Vec::new(),
    };
    if notice.image.is_none() {
        notice.image = preview::picture(state, &notice.pictures).await;
    }
    let notice = std::sync::Arc::new(notice);
    if !matches!(notice.audience, Audience::Users(_)) {
        to_server_channels(state, &notice).await?;
    }
    for (id, role, saved) in people {
        let prefs = Prefs::parse(saved.as_deref());
        if !prefs.on {
            continue;
        }
        if notice.item.is_some() || notice.library.is_some() {
            match as_user(state, id).await? {
                Some(user) if may_see(state, &user, &notice).await? => {}
                _ => continue,
            }
        }
        let rows: Vec<ChannelRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {CHANNEL_ROW} FROM notification_channels WHERE user_id = ?"
        )))
        .bind(id)
        .fetch_all(&state.db)
        .await?;
        let is_admin = matches!(role, Role::Owner | Role::Admin);
        for channel in rows {
            let overrides: HashMap<String, bool> =
                serde_json::from_str(&channel.overrides).unwrap_or_default();
            if wants(&prefs, channel.enabled, &overrides, notice.key, is_admin) {
                let (state, notice) = (state.clone(), notice.clone());
                tokio::spawn(async move {
                    deliver_twice(&state, Table::People, &channel, &notice).await
                });
            }
        }
    }
    Ok(())
}

/// Delivers `notice` to the server channels that carry it.
async fn to_server_channels(state: &AppState, notice: &std::sync::Arc<Notice>) -> sqlx::Result<()> {
    let rows: Vec<ServerChannelRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {SERVER_CHANNEL_ROW} FROM server_channels WHERE enabled = 1"
    )))
    .fetch_all(&state.db)
    .await?;
    if rows.is_empty() {
        return Ok(());
    }
    let library = match (notice.library, notice.item) {
        (Some(library), _) => Some(library),
        (None, Some(item)) => {
            sqlx::query_scalar("SELECT library_id FROM items WHERE id = ?")
                .bind(item)
                .fetch_optional(&state.db)
                .await?
        }
        (None, None) => None,
    };
    for row in rows {
        if row.wants(notice.key, library) {
            let (state, notice, channel) = (state.clone(), notice.clone(), row.channel());
            tokio::spawn(
                async move { deliver_twice(&state, Table::Server, &channel, &notice).await },
            );
        }
    }
    Ok(())
}

/// Delivers, tries once more after a while, and keeps the outcome on the channel.
async fn deliver_twice(state: &AppState, table: Table, channel: &ChannelRow, notice: &Notice) {
    let mut outcome = channels::deliver(state, channel, notice).await;
    if outcome.is_err() && channel.kind != "device" {
        tokio::time::sleep(state.notify.retry_after).await;
        outcome = channels::deliver(state, channel, notice).await;
    }
    keep_outcome(state, table, channel.id, &outcome).await;
}

pub async fn keep_outcome(
    state: &AppState,
    table: Table,
    channel: i64,
    outcome: &Result<(), String>,
) {
    let table = table.name();
    let result = match outcome {
        Ok(()) => {
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "UPDATE {table} SET last_error = NULL, last_ok_at = {NOW} WHERE id = ?"
            )))
            .bind(channel)
            .execute(&state.db)
            .await
        }
        Err(e) => {
            tracing::info!(channel, error = %e, "notification not delivered");
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "UPDATE {table} SET last_error = ? WHERE id = ?"
            )))
            .bind(e)
            .bind(channel)
            .execute(&state.db)
            .await
        }
    };
    if let Err(e) = result {
        tracing::warn!(error = %e, "cannot keep a channel's outcome");
    }
}

/// The JSON a webhook receives, and a device shows.
pub fn payload(notice: &Notice) -> serde_json::Value {
    json!({ "key": notice.key, "title": notice.title, "body": notice.body, "link": notice.link })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn prefs(on: bool, kinds: &[(&str, bool)]) -> Prefs {
        Prefs {
            on,
            kinds: kinds.iter().map(|(k, v)| (k.to_string(), *v)).collect(),
        }
    }

    #[test]
    fn the_rule() {
        let none = HashMap::new();
        let defaults = Prefs::default();
        // Every notification is on until the person turns it off.
        for kind in CATALOG {
            assert!(
                wants(&defaults, true, &none, kind.key, true),
                "{}",
                kind.key
            );
        }
        let quiet = prefs(true, &[("library.new", false)]);
        assert!(!wants(&quiet, true, &none, "library.new", false));
        // The main switch off wins over everything.
        let off = HashMap::from([("library.new".to_string(), true)]);
        assert!(!wants(&prefs(false, &[]), true, &off, "library.new", false));
        // One notification off.
        assert!(!wants(
            &prefs(true, &[("request.available", false)]),
            true,
            &none,
            "request.available",
            false
        ));
        // A channel's override wins over the person's switch, both ways.
        assert!(wants(&quiet, true, &off, "library.new", false));
        let blocked = HashMap::from([("request.available".to_string(), false)]);
        assert!(!wants(
            &defaults,
            true,
            &blocked,
            "request.available",
            false
        ));
        // A channel turned off gets nothing.
        assert!(!wants(&defaults, false, &none, "request.available", false));
        // Admin notifications never reach a user, even asked for.
        let asked = HashMap::from([("download.failed".to_string(), true)]);
        assert!(!wants(&defaults, true, &asked, "download.failed", false));
        assert!(wants(&defaults, true, &none, "download.failed", true));
        // Unknown keys go nowhere.
        assert!(!wants(&defaults, true, &none, "nope", true));
    }

    #[test]
    fn catalog_keys_are_unique() {
        let keys: std::collections::HashSet<_> = CATALOG.iter().map(|k| k.key).collect();
        assert_eq!(keys.len(), CATALOG.len());
    }
}
