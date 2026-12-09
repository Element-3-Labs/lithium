//! A music-only subset of the Jellyfin API, for music apps that speak Jellyfin (Finamp, Manet,
//! Feishin, Music Assistant). Apps sign in with the person's music app password (the one
//! Subsonic apps use, see `crate::music_api::password`) and get an access token ([`auth`]); every
//! call then acts as that person, so their access rules apply. Served under `/jellyfin` and at the
//! root paths Jellyfin apps use ([`ROOTS`], capitalized as Jellyfin writes them, so they never
//! meet the web UI's lowercase pages); the rest of the path matches in any case.

mod auth;
mod items;
mod media;
mod user;

use axum::Router;
use axum::extract::{Request, State};
use axum::http::{Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::any;
use serde_json::{Value, json};

use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::ApiError;

/// The Jellyfin version answered: the API shape (10.9+ lyrics, `/UserViews`) apps expect.
const VERSION: &str = "10.10.0";
/// Largest JSON body read (a playlist made of many tracks).
const MAX_BODY: usize = 1 << 20;
/// Most items one list returns.
const MAX_LIMIT: i64 = 10_000;

/// First path segments Jellyfin apps call at the root of the server.
const ROOTS: &[&str] = &[
    "System",
    "Users",
    "UserViews",
    "UserItems",
    "UserFavoriteItems",
    "UserPlayedItems",
    "Items",
    "Artists",
    "Albums",
    "Songs",
    "Audio",
    "MusicGenres",
    "Genres",
    "Playlists",
    "Sessions",
    "Shows",
    "Search",
    "QuickConnect",
    "Branding",
    "DisplayPreferences",
];

pub fn routes() -> Router<AppState> {
    let mut router = Router::new()
        .route("/jellyfin", any(handle))
        .route("/jellyfin/{*rest}", any(handle));
    for root in ROOTS {
        router = router
            .route(&format!("/{root}"), any(handle))
            .route(&format!("/{root}/{{*rest}}"), any(handle));
    }
    router
}

/// Whether request logs should leave out the query (`api_key` can be in it).
pub(crate) fn is_jellyfin_path(path: &str) -> bool {
    let first = path.trim_start_matches('/').split('/').next().unwrap_or("");
    first.eq_ignore_ascii_case("jellyfin") || ROOTS.contains(&first)
}

// ---- Ids ----

/// What a Jellyfin id stands for: each kind of Lithium id is encoded on its own.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Kind {
    /// An artist, album or track (`items`).
    Item = 1,
    /// A music library (a view).
    Library = 2,
    User = 3,
    Playlist = 4,
    /// A genre, by a hash of its name ([`genre_key`]).
    Genre = 5,
    /// A track's place in a playlist.
    Entry = 6,
}

/// The first 8 hex digits of every id this server gives: "Lith".
const MAGIC: &str = "4c697468";

/// A GUID (32 hex digits, no dashes, as Jellyfin writes them): the magic, the kind, the id.
pub(crate) fn guid(kind: Kind, id: i64) -> String {
    format!("{MAGIC}{:08x}{:016x}", kind as u32, id as u64)
}

/// The kind and id of a GUID this server gave, with or without dashes, in any case.
pub(crate) fn parse_guid(text: &str) -> Option<(Kind, i64)> {
    let hex: String = text
        .trim()
        .chars()
        .filter(|c| *c != '-')
        .collect::<String>()
        .to_ascii_lowercase();
    if hex.len() != 32 || !hex.starts_with(MAGIC) || !hex.is_ascii() {
        return None;
    }
    let kind = match u32::from_str_radix(&hex[8..16], 16).ok()? {
        1 => Kind::Item,
        2 => Kind::Library,
        3 => Kind::User,
        4 => Kind::Playlist,
        5 => Kind::Genre,
        6 => Kind::Entry,
        _ => return None,
    };
    let id = u64::from_str_radix(&hex[16..], 16).ok()? as i64;
    Some((kind, id))
}

/// The id of `kind` that `text` encodes; 404 for anything else.
pub(crate) fn id_of(text: &str, kind: Kind) -> Result<i64, ApiError> {
    match parse_guid(text) {
        Some((k, id)) if k == kind => Ok(id),
        _ => Err(ApiError::NotFound),
    }
}

/// A genre's id: FNV-1a of its lowercase name, so the same genre has the same id everywhere.
pub(crate) fn genre_key(name: &str) -> i64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in name.to_lowercase().bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    hash as i64
}

/// The server's Jellyfin id: stable, from Lithium's server id.
pub(crate) fn server_id(state: &AppState) -> String {
    crate::subsonic::auth::md5_hex(&state.identity.server_id)
}

/// Seconds as Jellyfin's ticks (100 ns).
pub(crate) fn ticks(seconds: f64) -> i64 {
    (seconds * 10_000_000.0).round() as i64
}

// ---- Parameters ----

/// The query string: keys match in any case (apps write `ParentId`, `parentId` or `parentid`).
pub(crate) struct Query(Vec<(String, String)>);

impl Query {
    /// The first non-empty value of `key`.
    pub fn get(&self, key: &str) -> Option<&str> {
        self.0
            .iter()
            .find(|(k, v)| k.eq_ignore_ascii_case(key) && !v.is_empty())
            .map(|(_, v)| v.as_str())
    }

    /// Every value of `key`, split at commas.
    pub fn list(&self, key: &str) -> Vec<&str> {
        self.split(key, ',')
    }

    /// Every value of `key`, split at `separator` (genre names at `|`).
    pub fn split(&self, key: &str, separator: char) -> Vec<&str> {
        self.0
            .iter()
            .filter(|(k, _)| k.eq_ignore_ascii_case(key))
            .flat_map(|(_, v)| v.split(separator))
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .collect()
    }

    pub fn int(&self, key: &str) -> Result<Option<i64>, ApiError> {
        self.get(key)
            .map(|v| {
                v.parse()
                    .map_err(|_| ApiError::BadRequest(format!("{key} must be a whole number")))
            })
            .transpose()
    }

    pub fn flag(&self, key: &str) -> bool {
        self.get(key)
            .is_some_and(|v| v.eq_ignore_ascii_case("true"))
    }

    /// `StartIndex` and `Limit` (at most [`MAX_LIMIT`]; none: all of them).
    pub fn page(&self) -> Result<(i64, i64), ApiError> {
        let start = self.int("StartIndex")?.unwrap_or(0).max(0);
        let limit = self.int("Limit")?.unwrap_or(MAX_LIMIT).clamp(0, MAX_LIMIT);
        Ok((start, limit))
    }
}

/// A JSON body's field, its name in any case.
pub(crate) fn field<'a>(body: &'a Value, name: &str) -> Option<&'a Value> {
    body.as_object()?
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v)
}

/// Jellyfin's paged list.
pub(crate) fn page(items: Vec<Value>, total: i64, start: i64) -> Value {
    json!({ "Items": items, "TotalRecordCount": total, "StartIndex": start })
}

fn empty_page() -> Value {
    page(Vec::new(), 0, 0)
}

// ---- Dispatch ----

/// One call: the method, the path's segments (after `/jellyfin`, lowercase), the query, the body.
pub(crate) struct Call {
    pub method: Method,
    pub path: Vec<String>,
    pub query: Query,
    pub body: Value,
}

async fn handle(State(state): State<AppState>, request: Request) -> Response {
    let (parts, body) = request.into_parts();
    let mut path: Vec<String> = parts
        .uri
        .path()
        .split('/')
        .filter(|s| !s.is_empty())
        .map(|s| {
            percent_encoding::percent_decode_str(s)
                .decode_utf8_lossy()
                .to_lowercase()
        })
        .collect();
    if path.first().is_some_and(|s| s == "jellyfin") {
        path.remove(0);
    }
    let query = Query(crate::subsonic::parse_form(parts.uri.query().unwrap_or("")));
    let body = match axum::body::to_bytes(body, MAX_BODY).await {
        Ok(bytes) if bytes.is_empty() => Value::Null,
        Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        Err(_) => return StatusCode::PAYLOAD_TOO_LARGE.into_response(),
    };
    let call = Call {
        method: parts.method.clone(),
        path,
        query,
        body,
    };
    match public(&state, &call, &parts.headers).await {
        Some(Ok(response)) => return response,
        Some(Err(error)) => return error.into_response(),
        None => {}
    }
    let signed_in = auth::authenticate(&state, &parts.headers, &call.query).await;
    // Covers load in image elements, without headers: the image tag of the item's JSON is the key.
    if let Some(id) = media::image_path(&call) {
        let user = signed_in.as_ref().ok().map(|(user, _)| user);
        return media::image(&state, user, id, &call.query)
            .await
            .unwrap_or_else(IntoResponse::into_response);
    }
    let (user, token) = match signed_in {
        Ok(signed_in) => signed_in,
        Err(error) => return error.into_response(),
    };
    let reply = match media::route(&state, &user, &call, parts).await {
        Some(reply) => reply,
        None => private(&state, &user, &token, &call)
            .await
            .map(|value| match value {
                Some(Value::Null) => StatusCode::NO_CONTENT.into_response(),
                Some(value) => axum::Json(value).into_response(),
                None => {
                    tracing::debug!(method = %call.method, path = %call.path.join("/"), "unknown Jellyfin call");
                    StatusCode::NOT_FOUND.into_response()
                }
            }),
    };
    reply.unwrap_or_else(IntoResponse::into_response)
}

/// Calls answered before signing in.
async fn public(
    state: &AppState,
    call: &Call,
    headers: &axum::http::HeaderMap,
) -> Option<Result<Response, ApiError>> {
    let path: Vec<&str> = call.path.iter().map(String::as_str).collect();
    let json = |value: Value| Some(Ok(axum::Json(value).into_response()));
    match (&call.method, path.as_slice()) {
        (_, ["system", "ping"]) => Some(Ok("\"Jellyfin Server\"".into_response())),
        (&Method::GET, ["system", "info", "public"]) => json(system_info(state).await),
        (&Method::GET, ["users", "public"]) => json(json!([])),
        (&Method::GET, ["quickconnect", "enabled"]) => json(json!(false)),
        (&Method::GET, ["branding", "configuration"]) => {
            json(json!({ "LoginDisclaimer": "", "CustomCss": "", "SplashscreenEnabled": false }))
        }
        (&Method::POST, ["users", "authenticatebyname"]) => Some(
            auth::sign_in(state, headers, &call.body)
                .await
                .map(|v| axum::Json(v).into_response()),
        ),
        _ => None,
    }
}

async fn system_info(state: &AppState) -> Value {
    let name: Option<String> =
        sqlx::query_scalar("SELECT name FROM server_identity WHERE id = 'self'")
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();
    json!({
        "ServerName": name.unwrap_or_else(|| state.identity.name.clone()),
        "Version": VERSION,
        "Id": server_id(state),
        "ProductName": "Jellyfin Server",
        "OperatingSystem": "",
        "StartupWizardCompleted": true,
        "LocalAddress": "",
    })
}

/// Calls of a signed-in app that answer JSON: `Ok(None)` for a call Lithium doesn't know,
/// `Some(Null)` for 204.
async fn private(
    state: &AppState,
    user: &CurrentUser,
    token: &str,
    call: &Call,
) -> Result<Option<Value>, ApiError> {
    use Method as M;
    let path: Vec<&str> = call.path.iter().map(String::as_str).collect();
    let q = &call.query;
    let c = items::Ctx::new(state, user);
    let value = match (&call.method, path.as_slice()) {
        // What music apps ask that Lithium has no data for: an empty list keeps them working.
        (
            &M::GET,
            ["shows", "nextup"]
            | ["items", "resume"]
            | ["useritems", "resume"]
            | ["users", _, "items", "resume"]
            | ["items", _, "similar"]
            | ["artists", _, "similar"]
            | ["albums", _, "similar"]
            | [
                "items",
                _,
                "thememedia" | "themesongs" | "specialfeatures" | "localtrailers",
            ],
        ) => empty_page(),
        (&M::GET, ["system", "info"]) => system_info(state).await,
        (&M::POST, ["sessions", "logout"]) => {
            auth::logout(state, token).await?;
            Value::Null
        }
        (&M::GET, ["users", "me"]) => c.user_json(),
        (&M::GET, ["users"]) => json!([c.user_json()]),
        (&M::GET, ["users", id]) => {
            if id_of(id, Kind::User)? != user.user.id {
                return Err(ApiError::NotFound);
            }
            c.user_json()
        }
        (&M::GET, ["userviews"] | ["users", _, "views"]) => c.views().await?,
        (&M::GET, ["items"] | ["users", _, "items"]) => c.items(q, &[]).await?,
        (&M::GET, ["items", "latest"] | ["users", _, "items", "latest"]) => c.latest(q).await?,
        (&M::GET, ["artists"] | ["artists", "albumartists"]) => {
            c.items(q, &["musicartist"]).await?
        }
        (&M::GET, ["musicgenres"] | ["genres"]) => c.genres(q).await?,
        (&M::GET, ["items", id] | ["users", _, "items", id]) => c.item(id).await?,
        (&M::DELETE, ["items", id]) => user::delete_playlist(&c, id).await?,
        (&M::GET, ["audio", id, "lyrics"]) => media::lyrics(&c, id).await?,
        (_, ["items" | "songs" | "albums" | "playlists", id, "instantmix"]) => {
            user::instant_mix(&c, Some(id), q).await?
        }
        (_, ["artists" | "musicgenres", "instantmix"]) => user::instant_mix(&c, None, q).await?,
        (_, ["artists", id, "instantmix"]) => user::instant_mix(&c, Some(id), q).await?,
        (&M::POST, ["sessions", "playing"]) => {
            user::playing(&c, &call.body, user::Report::Start).await?
        }
        (&M::POST, ["sessions", "playing", "progress"]) => {
            user::playing(&c, &call.body, user::Report::Progress).await?
        }
        (&M::POST, ["sessions", "playing", "stopped"]) => {
            user::playing(&c, &call.body, user::Report::Stopped).await?
        }
        (
            &M::POST,
            ["sessions", "playing", "ping"]
            | ["sessions", "capabilities"]
            | ["sessions", "capabilities", "full"],
        ) => Value::Null,
        (&M::GET, ["sessions"]) => json!([]),
        (&M::POST, ["users", _, "playeditems", id] | ["userplayeditems", id]) => {
            user::played(&c, id).await?
        }
        (&M::POST, ["users", _, "favoriteitems", id] | ["userfavoriteitems", id]) => {
            user::favorite(&c, id, true).await?
        }
        (&M::DELETE, ["users", _, "favoriteitems", id] | ["userfavoriteitems", id]) => {
            user::favorite(&c, id, false).await?
        }
        (&M::POST, ["playlists"]) => user::create_playlist(&c, q, &call.body).await?,
        (&M::POST, ["playlists", id]) => user::rename_playlist(&c, id, q, &call.body).await?,
        (&M::GET, ["playlists", id, "items"]) => c.playlist_items(id, q).await?,
        (&M::POST, ["playlists", id, "items"]) => user::add_to_playlist(&c, id, q).await?,
        (&M::DELETE, ["playlists", id, "items"]) => user::remove_from_playlist(&c, id, q).await?,
        (&M::GET, ["displaypreferences", _]) => json!({
            "Id": "usersettings", "SortBy": "SortName", "SortOrder": "Ascending",
            "RememberIndexing": false, "RememberSorting": false, "CustomPrefs": {},
            "Client": q.get("client").unwrap_or("emby"),
        }),
        (&M::GET, ["search", "hints"]) => json!({ "SearchHints": [], "TotalRecordCount": 0 }),
        _ => return Ok(None),
    };
    Ok(Some(value))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_go_both_ways() {
        let id = guid(Kind::Item, 42);
        assert_eq!(id, "4c69746800000001000000000000002a");
        assert_eq!(parse_guid(&id), Some((Kind::Item, 42)));
        let dashed = "4C697468-0000-0002-0000-00000000002A";
        assert_eq!(parse_guid(dashed), Some((Kind::Library, 42)));
        assert_eq!(id_of(&id, Kind::Item).unwrap(), 42);
        assert!(id_of(&id, Kind::Playlist).is_err());
        assert_eq!(parse_guid("f27caa37e5142225cceded48f6553502"), None);
        assert_eq!(parse_guid("4c697468000000090000000000000001"), None);
        assert_eq!(parse_guid("4c69746800000001000000000000002"), None);
        assert_eq!(parse_guid("4c69746800000001000000000000002é"), None);
        let genre = genre_key("Rock");
        assert_eq!(genre, genre_key("rock"));
        assert_eq!(
            parse_guid(&guid(Kind::Genre, genre)),
            Some((Kind::Genre, genre))
        );
        assert_eq!(ticks(1.5), 15_000_000);
    }

    #[test]
    fn queries_match_in_any_case() {
        let q = Query(crate::subsonic::parse_form(
            "parentId=a&IncludeItemTypes=Audio,MusicAlbum&genres=Rock|Pop&Limit=x&empty=",
        ));
        assert_eq!(q.get("ParentId"), Some("a"));
        assert_eq!(q.list("includeitemtypes"), ["Audio", "MusicAlbum"]);
        assert_eq!(q.split("Genres", '|'), ["Rock", "Pop"]);
        assert_eq!(q.list("Genres"), ["Rock|Pop"]);
        assert!(q.int("limit").is_err());
        assert_eq!(q.get("empty"), None);
        assert!(is_jellyfin_path("/Items/1"));
        assert!(is_jellyfin_path("/JellyFin/Items"));
        assert!(!is_jellyfin_path("/items/1"));
        assert!(!is_jellyfin_path("/rest/ping"));
    }
}
