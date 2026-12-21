//! Notifications: what a person can be told, their switches, their channels, and delivery.
//!
//! Callers build the words ([`Notice`]) and call [`send`]; this module picks who gets it on
//! which channel ([`wants`]) and delivers in the background, keeping each channel's last error.

pub mod channels;
mod email;
pub mod preview;
pub mod sources;
pub mod whatsapp;

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::json;
use utoipa::ToSchema;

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

/// A person's switches: the main one, per notification (absent = its default), and which new
/// titles they're told about. Saved as JSON in `users.notifications`, synced to their other
/// servers; their libraries are kept apart (`users.notify_libraries`), as ids are this server's.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Prefs {
    pub on: bool,
    #[serde(default)]
    pub kinds: HashMap<String, bool>,
    #[serde(flatten)]
    pub filters: Filters,
}

impl Default for Prefs {
    fn default() -> Self {
        Self {
            on: true,
            kinds: HashMap::new(),
            filters: Filters::default(),
        }
    }
}

impl Prefs {
    /// From `users.notifications` and `users.notify_libraries`.
    pub fn parse(saved: Option<&str>) -> Self {
        saved
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or_default()
    }
    /// With the person's libraries (`users.notify_libraries`).
    pub fn with_libraries(mut self, libraries: Option<&str>) -> Self {
        self.filters.libraries = libraries.and_then(|l| serde_json::from_str(l).ok());
        self
    }
    /// The person's switch for `key`.
    pub fn enabled(&self, kind: &Kind) -> bool {
        self.kinds.get(kind.key).copied().unwrap_or(kind.default)
    }
}

/// What a new title is, for "what counts as new".
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Part {
    Movie,
    /// A show new to the library.
    Show,
    /// A season of a show already there.
    Season,
    /// Season 0 of a show already there.
    Special,
    Album,
    Video,
    /// New episodes of a show the person follows: always told.
    Episodes,
}

/// What counts as new: everything but specials, unless chosen otherwise.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(default)]
pub struct Announce {
    pub movies: bool,
    pub shows: bool,
    pub seasons: bool,
    pub specials: bool,
    pub albums: bool,
    pub videos: bool,
}

impl Default for Announce {
    fn default() -> Self {
        Self {
            movies: true,
            shows: true,
            seasons: true,
            specials: false,
            albums: true,
            videos: true,
        }
    }
}

impl Announce {
    pub fn has(&self, part: Part) -> bool {
        match part {
            Part::Movie => self.movies,
            Part::Show => self.shows,
            Part::Season => self.seasons,
            Part::Special => self.specials,
            Part::Album => self.albums,
            Part::Video => self.videos,
            Part::Episodes => true,
        }
    }
}

/// Which new titles are told. A field left out leaves the choice to the level above: a channel's
/// to its person's, a person's to the defaults (every library, no genre skipped, [`Announce`]).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct Filters {
    /// Library ids; absent: as above (for a person: every library); empty: every library.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub libraries: Option<Vec<i64>>,
    /// Genres whose titles aren't told (any case).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skip_genres: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub announce: Option<Announce>,
}

impl Filters {
    pub fn parse(saved: &str) -> Self {
        serde_json::from_str(saved).unwrap_or_default()
    }

    /// These choices, with `base`'s where none was made.
    pub fn over(&self, base: &Filters) -> Filters {
        Filters {
            libraries: self.libraries.clone().or_else(|| base.libraries.clone()),
            skip_genres: self
                .skip_genres
                .clone()
                .or_else(|| base.skip_genres.clone()),
            announce: self.announce.or(base.announce),
        }
    }

    pub fn keeps_library(&self, library: i64) -> bool {
        self.libraries
            .as_ref()
            .is_none_or(|only| only.is_empty() || only.contains(&library))
    }

    /// Whether `title` is told under these choices.
    pub fn keeps(&self, title: &NewTitle) -> bool {
        let skipped = self.skip_genres.as_deref().unwrap_or_default();
        self.keeps_library(title.library)
            && self.announce.unwrap_or_default().has(title.part)
            && !title
                .genres
                .iter()
                .any(|g| skipped.iter().any(|s| s.eq_ignore_ascii_case(g)))
    }
}

/// A title in a new-titles notice.
#[derive(Debug, Clone)]
pub struct NewTitle {
    /// The item told about (pictured, and checked for who may see it).
    pub id: i64,
    pub library: i64,
    /// As listed: "Dune", "Severance, season 2", "Discovery (Daft Punk)".
    pub title: String,
    /// Its own name, without its show or artist: "Dune", "Season 2", "Discovery".
    pub name: String,
    /// The show or artist it belongs to.
    pub of: Option<String>,
    /// Its episodes' numbers, "S01E03", when all are known: a show's new episodes, or the one
    /// episode a new show or season came with.
    pub codes: Option<String>,
    pub part: Part,
    pub genres: Vec<String>,
    /// New episodes of a show, in an episodes summary.
    pub episodes: i64,
}

/// A notice listing new titles: worded again for each person and channel, from what they keep.
#[derive(Debug, Clone)]
pub struct Listing {
    pub titles: Vec<NewTitle>,
    pub heading: Heading,
}

#[derive(Debug, Clone)]
pub enum Heading {
    /// "3 new in Movies".
    NewIn(String),
    /// "12 new episodes".
    Episodes,
}

/// "1 new movie", "2 new Friends episodes".
fn counted(n: i64, of: Option<&str>, word: &str) -> String {
    let s = if n == 1 { "" } else { "s" };
    match of {
        Some(of) => format!("{n} new {of} {word}{s}"),
        None => format!("{n} new {word}{s}"),
    }
}

impl Listing {
    /// The title and body for `kept`, as specific as they allow: one show's episodes, then one
    /// kind of title (of one artist or show), then the library.
    pub fn words(&self, kept: &[&NewTitle]) -> (String, String) {
        let names: Vec<String> = kept.iter().map(|t| t.title.clone()).collect();
        let Some(first) = kept.first() else {
            return (String::new(), String::new());
        };
        let show = |t: &NewTitle| t.of.clone().unwrap_or_else(|| t.name.clone());
        // Episodes: a show's new ones, or the one a new show or season came with.
        let episodes = |t: &NewTitle| match t.part {
            Part::Episodes => Some(t.episodes),
            Part::Show | Part::Season | Part::Special if t.codes.is_some() => Some(1),
            _ => None,
        };
        if kept
            .iter()
            .all(|t| episodes(t).is_some() && show(t) == show(first))
        {
            let n: i64 = kept.iter().filter_map(|t| episodes(t)).sum();
            let codes: Option<Vec<String>> = kept.iter().map(|t| t.codes.clone()).collect();
            let body = codes.map_or_else(|| show(first), |c| c.join(", "));
            return (counted(n, Some(&show(first)), "episode"), body);
        }
        let word = match first.part {
            Part::Movie => "movie",
            Part::Show => "show",
            Part::Season => "season",
            Part::Album => "album",
            Part::Video => "video",
            Part::Special | Part::Episodes => "",
        };
        if !word.is_empty() && kept.iter().all(|t| t.part == first.part) {
            let n = kept.len() as i64;
            // One artist's albums, one show's seasons: named once, in the heading.
            if first.of.is_some() && kept.iter().all(|t| t.of == first.of) {
                let short: Vec<String> = kept.iter().map(|t| t.name.clone()).collect();
                return (
                    counted(n, first.of.as_deref(), word),
                    sources::listed(&short),
                );
            }
            return (counted(n, None, word), sources::listed(&names));
        }
        let heading = match &self.heading {
            Heading::NewIn(library) => format!("{} new in {library}", kept.len()),
            Heading::Episodes => {
                let n: i64 = kept.iter().map(|t| t.episodes).sum();
                if n == 1 {
                    "New episode".into()
                } else {
                    format!("{n} new episodes")
                }
            }
        };
        (heading, sources::listed(&names))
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
#[derive(Clone)]
pub enum Audience {
    Users(Vec<i64>),
    Admins,
    Everyone,
    /// Only the server's channels: the public twin of personal notices.
    Server,
}

/// A notification, worded.
#[derive(Clone)]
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
    /// New titles: each person and channel is told only those they may see and keep, the title,
    /// body and pictures worded from them.
    pub listing: Option<Listing>,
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
        "download.failed" => "⚠️",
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
    /// Every channel may write to local addresses (tests, whose receivers are local).
    pub local_ok: bool,
    /// New titles are told once their library has had none for this long: 10 minutes, or
    /// `LITHIUM_NOTIFY_QUIET_SECS` (test servers).
    pub quiet: Duration,
}

impl Default for Notifier {
    fn default() -> Self {
        Self {
            // No redirects: they could lead a person's webhook onto the server's own network.
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(10))
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .unwrap_or_default(),
            telegram_api: "https://api.telegram.org".into(),
            ntfy_server: "https://ntfy.sh".into(),
            update_feed:
                "https://github.com/Element-3-Labs/lithium/releases/latest/download/latest.json"
                    .into(),
            retry_after: Duration::from_secs(30),
            local_ok: false,
            quiet: std::env::var("LITHIUM_NOTIFY_QUIET_SECS")
                .ok()
                .and_then(|s| s.parse().ok())
                .map_or(Duration::from_secs(10 * 60), Duration::from_secs),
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
    /// JSON [`Filters`]: the channel's own, over its person's.
    pub filters: String,
    /// It may write to the server's own network: an admin's or the server's channel.
    #[sqlx(skip)]
    pub local_ok: bool,
}

pub const CHANNEL_ROW: &str =
    "id, user_id, kind, name, config, secret, session_id, enabled, overrides, filters";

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
    /// JSON [`Filters`]: genres to skip and what counts as new (libraries are the column above).
    pub filters: String,
}

pub const SERVER_CHANNEL_ROW: &str =
    "id, kind, name, config, secret, enabled, kinds, libraries, filters";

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
            filters: "{}".into(),
            local_ok: true,
        }
    }

    /// Its choices of new titles.
    pub fn new_filters(&self) -> Filters {
        Filters {
            libraries: self
                .libraries
                .as_deref()
                .and_then(|l| serde_json::from_str(l).ok()),
            ..Filters::parse(&self.filters)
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

/// The listed titles `user` may see; for server channels (`None`), the shown ones.
async fn visible_titles(
    state: &AppState,
    listing: &Listing,
    user: Option<&CurrentUser>,
) -> sqlx::Result<HashSet<i64>> {
    let ids: Vec<i64> = listing.titles.iter().map(|t| t.id).collect();
    let rule = match user {
        Some(user) => crate::library::item_visible("i", user),
        None => crate::library::shown("i"),
    };
    let visible: Vec<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT i.id FROM items i WHERE i.id IN (SELECT value FROM json_each(?)) AND {rule}"
    )))
    .bind(serde_json::to_string(&ids).unwrap_or_default())
    .fetch_all(&state.db)
    .await?;
    Ok(visible.into_iter().collect())
}

/// Notifications about new titles, which people and channels filter (see [`Filters`]).
fn about_new_titles(key: &str) -> bool {
    matches!(key, "library.new" | "episode.new")
}

/// Notices worded for the titles a person or channel keeps, by those titles' ids: made once.
type Variants = HashMap<Vec<i64>, Arc<Notice>>;

/// What `filters` let through of `notice`: itself, a version worded for the titles kept (of those
/// `visible`), or nothing.
async fn told(
    state: &AppState,
    notice: &Arc<Notice>,
    filters: &Filters,
    visible: Option<&HashSet<i64>>,
    variants: &mut Variants,
) -> Option<Arc<Notice>> {
    if !about_new_titles(notice.key) {
        return Some(notice.clone());
    }
    let Some(listing) = &notice.listing else {
        // About a whole library (its first scan): its choice of libraries.
        return notice
            .library
            .is_none_or(|l| filters.keeps_library(l))
            .then(|| notice.clone());
    };
    let kept: Vec<&NewTitle> = listing
        .titles
        .iter()
        .filter(|t| visible.is_none_or(|v| v.contains(&t.id)) && filters.keeps(t))
        .collect();
    if kept.is_empty() {
        return None;
    }
    let ids: Vec<i64> = kept.iter().map(|t| t.id).collect();
    if let Some(variant) = variants.get(&ids) {
        return Some(variant.clone());
    }
    let (title, body) = listing.words(&kept);
    let mut variant = Notice {
        title,
        body,
        pictures: ids.clone(),
        listing: None,
        ..(**notice).clone()
    };
    variant.image = preview::picture(state, &variant.pictures).await;
    let variant = Arc::new(variant);
    variants.insert(ids, variant.clone());
    Some(variant)
}

/// Delivers `notice` to every channel that wants it, in the background.
pub async fn send(state: &AppState, notice: Notice) {
    if let Err(e) = route(state, notice).await {
        tracing::warn!(error = %e, "notification not sent");
    }
}

/// A delivery to make: where, and the notice as worded for it.
type Delivery = (Table, ChannelRow, Arc<Notice>);

async fn route(state: &AppState, notice: Notice) -> sqlx::Result<()> {
    type Person = (i64, Role, Option<String>, Option<String>);
    const COLUMNS: &str = "id, role, notifications, notify_libraries";
    let people: Vec<Person> = match &notice.audience {
        Audience::Users(ids) if ids.is_empty() => return Ok(()),
        Audience::Users(ids) => {
            sqlx::query_as(sqlx::AssertSqlSafe(format!(
                "SELECT {COLUMNS} FROM users WHERE id IN (SELECT value FROM json_each(?))"
            )))
            .bind(serde_json::to_string(ids).unwrap_or_default())
            .fetch_all(&state.db)
            .await?
        }
        Audience::Admins => {
            sqlx::query_as(sqlx::AssertSqlSafe(format!(
                "SELECT {COLUMNS} FROM users WHERE role IN ('owner', 'admin')"
            )))
            .fetch_all(&state.db)
            .await?
        }
        Audience::Everyone => {
            sqlx::query_as(sqlx::AssertSqlSafe(format!("SELECT {COLUMNS} FROM users")))
                .fetch_all(&state.db)
                .await?
        }
        Audience::Server => Vec::new(),
    };
    let notice = Arc::new(notice);
    let mut variants = Variants::new();
    let mut deliveries: Vec<Delivery> = Vec::new();
    if !matches!(notice.audience, Audience::Users(_)) {
        to_server_channels(state, &notice, &mut variants, &mut deliveries).await?;
    }
    let about = notice.item.is_some() || notice.library.is_some() || notice.listing.is_some();
    for (id, role, saved, libraries) in people {
        let prefs = Prefs::parse(saved.as_deref()).with_libraries(libraries.as_deref());
        if !prefs.on {
            continue;
        }
        let user = if about {
            match as_user(state, id).await? {
                Some(user) if may_see(state, &user, &notice).await? => Some(user),
                _ => continue,
            }
        } else {
            None
        };
        let visible = match &notice.listing {
            Some(listing) => Some(visible_titles(state, listing, user.as_ref()).await?),
            None => None,
        };
        let rows: Vec<ChannelRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {CHANNEL_ROW} FROM notification_channels WHERE user_id = ?"
        )))
        .bind(id)
        .fetch_all(&state.db)
        .await?;
        let is_admin = matches!(role, Role::Owner | Role::Admin);
        for mut channel in rows {
            let overrides: HashMap<String, bool> =
                serde_json::from_str(&channel.overrides).unwrap_or_default();
            if !wants(&prefs, channel.enabled, &overrides, notice.key, is_admin) {
                continue;
            }
            let filters = Filters::parse(&channel.filters).over(&prefs.filters);
            if let Some(told) =
                told(state, &notice, &filters, visible.as_ref(), &mut variants).await
            {
                channel.local_ok = is_admin;
                deliveries.push((Table::People, channel, told));
            }
        }
    }
    deliver_all(state, &notice, deliveries).await;
    Ok(())
}

/// Spawns the deliveries; the notice as it came gets its picture once, if anyone gets it.
async fn deliver_all(state: &AppState, notice: &Arc<Notice>, deliveries: Vec<Delivery>) {
    let mut pictured: Option<Arc<Notice>> = None;
    for (table, channel, mut told) in deliveries {
        if Arc::ptr_eq(&told, notice) && notice.image.is_none() && !notice.pictures.is_empty() {
            if pictured.is_none() {
                let mut with = (**notice).clone();
                with.image = preview::picture(state, &notice.pictures).await;
                pictured = Some(Arc::new(with));
            }
            told = pictured.clone().unwrap_or(told);
        }
        let state = state.clone();
        tokio::spawn(async move { deliver_twice(&state, table, &channel, &told).await });
    }
}

/// The server channels that carry `notice`, with what they keep of it.
async fn to_server_channels(
    state: &AppState,
    notice: &Arc<Notice>,
    variants: &mut Variants,
    deliveries: &mut Vec<Delivery>,
) -> sqlx::Result<()> {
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
    let shown = match &notice.listing {
        Some(listing) => Some(visible_titles(state, listing, None).await?),
        None => None,
    };
    for row in rows {
        if !row.wants(notice.key, library) {
            continue;
        }
        if let Some(told) = told(state, notice, &row.new_filters(), shown.as_ref(), variants).await
        {
            deliveries.push((Table::Server, row.channel(), told));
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
            filters: Filters::default(),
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

    fn title(library: i64, part: Part, genres: &[&str]) -> NewTitle {
        NewTitle {
            id: 1,
            library,
            title: "A".into(),
            name: "A".into(),
            of: None,
            codes: None,
            part,
            genres: genres.iter().map(|g| g.to_string()).collect(),
            episodes: 0,
        }
    }

    #[test]
    fn filters_keep_what_was_chosen() {
        let every = Filters::default();
        assert!(every.keeps(&title(1, Part::Movie, &["Horror"])));
        // Specials only when asked for; a followed show's episodes always.
        assert!(!every.keeps(&title(1, Part::Special, &[])));
        assert!(every.keeps(&title(1, Part::Episodes, &[])));
        let person = Filters {
            libraries: Some(vec![1]),
            skip_genres: Some(vec!["horror".into()]),
            announce: Some(Announce {
                seasons: false,
                ..Announce::default()
            }),
        };
        assert!(!person.keeps(&title(2, Part::Movie, &[])));
        assert!(!person.keeps(&title(1, Part::Movie, &["Drama", "Horror"])));
        assert!(!person.keeps(&title(1, Part::Season, &[])));
        assert!(person.keeps(&title(1, Part::Show, &["Drama"])));
        // A channel's own choice wins; what it leaves out is its person's.
        let channel = Filters {
            libraries: Some(vec![2]),
            ..Filters::default()
        }
        .over(&person);
        assert!(channel.keeps(&title(2, Part::Movie, &[])));
        assert!(!channel.keeps(&title(1, Part::Movie, &[])));
        assert!(!channel.keeps(&title(2, Part::Movie, &["Horror"])));
        // A channel's own "every library" wins over its person's few.
        let every = Filters {
            libraries: Some(vec![]),
            ..Filters::default()
        }
        .over(&person);
        assert!(every.keeps(&title(3, Part::Movie, &[])));
        // Saved choices without the newer fields still read.
        assert_eq!(Filters::parse("{}"), Filters::default());
        let old = Prefs::parse(Some(r#"{"on":true,"kinds":{"library.new":false}}"#));
        assert_eq!(old.filters, Filters::default());
        let saved = Prefs::parse(Some(r#"{"on":true,"announce":{"seasons":false}}"#));
        assert_eq!(
            saved.filters.announce.map(|a| (a.seasons, a.movies)),
            Some((false, true))
        );
    }

    #[test]
    fn listings_are_worded_from_what_is_kept() {
        let listing = Listing {
            titles: Vec::new(),
            heading: Heading::NewIn("Movies".into()),
        };
        let named = |part, name: &str, of: Option<&str>| NewTitle {
            title: match of {
                Some(of) => format!("{name} ({of})"),
                None => name.into(),
            },
            name: name.into(),
            of: of.map(Into::into),
            ..title(1, part, &[])
        };
        let (a, b) = (
            named(Part::Movie, "Predator", None),
            named(Part::Movie, "Godzilla", None),
        );
        assert_eq!(
            listing.words(&[&a, &b]),
            ("2 new movies".into(), "Predator, Godzilla".into())
        );
        let toxicity = named(Part::Album, "Toxicity", Some("System of a Down"));
        assert_eq!(
            listing.words(&[&toxicity]),
            ("1 new System of a Down album".into(), "Toxicity".into())
        );
        let discovery = named(Part::Album, "Discovery", Some("Daft Punk"));
        assert_eq!(listing.words(&[&toxicity, &discovery]).0, "2 new albums");
        assert_eq!(listing.words(&[&a, &toxicity]).0, "2 new in Movies");
        // A new show come with one episode is told as that episode.
        let dexter = NewTitle {
            codes: Some("S01E01".into()),
            ..named(Part::Show, "Dexter", None)
        };
        assert_eq!(
            listing.words(&[&dexter]),
            ("1 new Dexter episode".into(), "S01E01".into())
        );
        let episodes = Listing {
            titles: Vec::new(),
            heading: Heading::Episodes,
        };
        let show = NewTitle {
            episodes: 2,
            codes: Some("S03E10, S03E11".into()),
            ..named(Part::Episodes, "Friends", None)
        };
        assert_eq!(
            episodes.words(&[&show]),
            ("2 new Friends episodes".into(), "S03E10, S03E11".into())
        );
        let more = NewTitle {
            episodes: 3,
            ..named(Part::Episodes, "Severance", None)
        };
        assert_eq!(
            episodes.words(&[&show, &more]),
            ("5 new episodes".into(), "Friends, Severance".into())
        );
    }

    #[test]
    fn catalog_keys_are_unique() {
        let keys: std::collections::HashSet<_> = CATALOG.iter().map(|k| k.key).collect();
        assert_eq!(keys.len(), CATALOG.len());
    }
}
