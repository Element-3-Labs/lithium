//! The Subsonic API (1.16.1, OpenSubsonic) at `/rest/{method}`, for third-party music apps
//! (Symfonium, Feishin, Tempo, DSub…). Each call signs in with the person's app password
//! ([`auth`]) and acts as them, so their access rules apply. Methods return a JSON value, sent as
//! JSON with `f=json`, else as XML ([`xml`]).

pub(crate) mod auth;
pub(crate) mod browse;
mod media;
mod user;
mod xml;

use axum::Router;
use axum::extract::{Path, Request, State};
use axum::http::{Method, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use percent_encoding::percent_decode_str;
use serde_json::{Map, Value, json};

use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::ApiError;

/// The Subsonic API version answered.
const VERSION: &str = "1.16.1";
/// Largest form body read (a long `savePlayQueue`).
const MAX_BODY: usize = 1 << 20;

/// Subsonic's error codes.
pub(crate) const GENERIC: u16 = 0;
pub(crate) const MISSING: u16 = 10;
pub(crate) const WRONG_CREDENTIALS: u16 = 40;
pub(crate) const NOT_ALLOWED: u16 = 50;
pub(crate) const NOT_FOUND: u16 = 70;

/// A failed call: a Subsonic error code and its message.
#[derive(Debug)]
pub(crate) struct Fail {
    pub code: u16,
    pub message: String,
}

impl Fail {
    pub fn new(code: u16, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn not_found() -> Self {
        Self::new(NOT_FOUND, "Not found")
    }
}

impl<E: Into<ApiError>> From<E> for Fail {
    fn from(error: E) -> Self {
        match error.into() {
            ApiError::NotFound => Self::not_found(),
            ApiError::Forbidden => Self::new(NOT_ALLOWED, "Not allowed"),
            ApiError::Unauthorized => Self::new(WRONG_CREDENTIALS, "Wrong username or password"),
            ApiError::TooManyRequests { .. } => Self::new(
                WRONG_CREDENTIALS,
                "Too many failed sign-ins; try again later",
            ),
            ApiError::BadRequest(m) | ApiError::Conflict(m) | ApiError::Rejected(_, m) => {
                Self::new(GENERIC, m)
            }
            ApiError::Internal(e) => {
                tracing::error!(error = format!("{e:#}"), "subsonic call failed");
                Self::new(GENERIC, "Internal error")
            }
        }
    }
}

pub(crate) type Reply = Result<Value, Fail>;

/// A call's parameters: the query string and the form body, repeated keys kept.
pub(crate) struct Params(Vec<(String, String)>);

impl Params {
    /// The first value of `key`, if given.
    pub fn get(&self, key: &str) -> Option<&str> {
        self.0
            .iter()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.as_str())
    }

    /// Every value of `key`, in order.
    pub fn all(&self, key: &str) -> Vec<&str> {
        self.0
            .iter()
            .filter(|(k, _)| k == key)
            .map(|(_, v)| v.as_str())
            .collect()
    }

    pub fn required(&self, key: &str) -> Result<&str, Fail> {
        self.get(key)
            .filter(|v| !v.is_empty())
            .ok_or_else(|| Fail::new(MISSING, format!("Required parameter is missing: {key}")))
    }

    /// The id `key` names; one this server can't have is not found.
    pub fn id(&self, key: &str) -> Result<i64, Fail> {
        parse_id(self.required(key)?)
    }

    /// Every id `key` names.
    pub fn ids(&self, key: &str) -> Result<Vec<i64>, Fail> {
        self.all(key).into_iter().map(parse_id).collect()
    }

    /// A whole number, if given (empty counts as not given).
    pub fn int(&self, key: &str) -> Result<Option<i64>, Fail> {
        match self.get(key).filter(|v| !v.is_empty()) {
            None => Ok(None),
            Some(v) => v
                .parse()
                .map(Some)
                .map_err(|_| Fail::new(GENERIC, format!("{key} must be a whole number"))),
        }
    }

    /// A page size: `default` when not given, at most 500.
    pub fn count(&self, key: &str, default: i64) -> Result<i64, Fail> {
        Ok(self.int(key)?.unwrap_or(default).clamp(0, 500))
    }

    pub fn offset(&self, key: &str) -> Result<i64, Fail> {
        Ok(self.int(key)?.unwrap_or(0).max(0))
    }

    pub fn flag(&self, key: &str) -> Option<bool> {
        self.get(key).map(|v| v.eq_ignore_ascii_case("true"))
    }
}

pub(crate) fn parse_id(value: &str) -> Result<i64, Fail> {
    value.trim().parse().map_err(|_| Fail::not_found())
}

/// `application/x-www-form-urlencoded` pairs.
pub(crate) fn parse_form(text: &str) -> Vec<(String, String)> {
    let decode = |s: &str| {
        percent_decode_str(&s.replace('+', " "))
            .decode_utf8_lossy()
            .into_owned()
    };
    text.split('&')
        .filter(|pair| !pair.is_empty())
        .map(|pair| {
            let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
            (decode(key), decode(value))
        })
        .collect()
}

/// `/rest/{method}`, by GET or POST (OpenSubsonic `formPost`).
pub fn routes() -> Router<AppState> {
    Router::new().route("/rest/{method}", get(handle).post(handle))
}

async fn handle(
    State(state): State<AppState>,
    Path(method): Path<String>,
    request: Request,
) -> Response {
    let (parts, body) = request.into_parts();
    let mut pairs = parse_form(parts.uri.query().unwrap_or(""));
    let form = parts
        .headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.starts_with("application/x-www-form-urlencoded"));
    let json = |pairs: &[(String, String)]| {
        pairs
            .iter()
            .any(|(k, v)| k == "f" && (v == "json" || v == "jsonp"))
    };
    if parts.method == Method::POST && form {
        match axum::body::to_bytes(body, MAX_BODY).await {
            Ok(bytes) => pairs.extend(parse_form(&String::from_utf8_lossy(&bytes))),
            Err(_) => {
                return respond(
                    json(&pairs),
                    Err(Fail::new(GENERIC, "The form is too large")),
                );
            }
        }
    }
    let params = Params(pairs);
    let json = json(&params.0);
    let method = method.strip_suffix(".view").unwrap_or(&method);
    // Public, so clients learn what the server supports before signing in.
    if method == "getOpenSubsonicExtensions" {
        return respond(json, Ok(extensions()));
    }
    let user = match auth::sign_in(&state, &params).await {
        Ok(user) => user,
        Err(fail) => return respond(json, Err(fail)),
    };
    let media = match method {
        "stream" => Some(media::stream(&state, &user, &params, parts, false).await),
        "download" => Some(media::stream(&state, &user, &params, parts, true).await),
        "getCoverArt" => Some(media::cover_art(&state, &user, &params).await),
        _ => None,
    };
    match media {
        Some(Ok(response)) => response,
        Some(Err(fail)) => respond(json, Err(fail)),
        None => respond(json, call(&state, &user, &params, method).await),
    }
}

/// The methods answered with data.
async fn call(state: &AppState, user: &CurrentUser, params: &Params, method: &str) -> Reply {
    match method {
        "ping" => Ok(json!({})),
        "getLicense" => Ok(json!({ "license": { "valid": true } })),
        "getScanStatus" => browse::scan_status(state, user).await,
        "getMusicFolders" => browse::music_folders(state, user).await,
        "getArtists" => browse::artists(state, user, params, true).await,
        "getIndexes" => browse::artists(state, user, params, false).await,
        "getArtist" => browse::artist(state, user, params).await,
        "getAlbum" => browse::album(state, user, params).await,
        "getSong" => browse::song(state, user, params).await,
        "getMusicDirectory" => browse::directory(state, user, params).await,
        "getGenres" => browse::genres(state, user).await,
        "getArtistInfo" => browse::artist_info(state, user, params, "artistInfo").await,
        "getArtistInfo2" => browse::artist_info(state, user, params, "artistInfo2").await,
        "getAlbumInfo" | "getAlbumInfo2" => browse::album_info(state, user, params).await,
        "getAlbumList" => browse::album_list(state, user, params, false).await,
        "getAlbumList2" => browse::album_list(state, user, params, true).await,
        "getRandomSongs" => browse::random_songs(state, user, params).await,
        "getSongsByGenre" => browse::songs_by_genre(state, user, params).await,
        "getStarred" => browse::starred(state, user, params, false).await,
        "getStarred2" => browse::starred(state, user, params, true).await,
        "getNowPlaying" => Ok(json!({ "nowPlaying": {} })),
        "search2" => browse::search(state, user, params, false).await,
        "search3" => browse::search(state, user, params, true).await,
        "getLyricsBySongId" => media::lyrics_by_song(state, user, params).await,
        "getLyrics" => media::lyrics(state, user, params).await,
        "star" => user::star(state, user, params, true).await,
        "unstar" => user::star(state, user, params, false).await,
        "setRating" => user::set_rating(state, user, params).await,
        "scrobble" => user::scrobble(state, user, params).await,
        "getPlaylists" => user::playlists(state, user).await,
        "getPlaylist" => user::playlist(state, user, params.id("id")?).await,
        "createPlaylist" => user::create_playlist(state, user, params).await,
        "updatePlaylist" => user::update_playlist(state, user, params).await,
        "deletePlaylist" => user::delete_playlist(state, user, params).await,
        "getPlayQueue" => user::play_queue(state, user).await,
        "savePlayQueue" => user::save_play_queue(state, user, params).await,
        "getUser" => user::get_user(state, user, params).await,
        _ => Err(Fail::new(
            GENERIC,
            format!("{method} isn't supported by Lithium"),
        )),
    }
}

fn extensions() -> Value {
    json!({ "openSubsonicExtensions": [
        { "name": "formPost", "versions": [1] },
        { "name": "songLyrics", "versions": [1] },
    ] })
}

/// Drops null fields, so optional fields that are unknown are left out (as in XML).
fn prune(value: &mut Value) {
    match value {
        Value::Object(map) => {
            map.retain(|_, v| !v.is_null());
            map.values_mut().for_each(prune);
        }
        Value::Array(entries) => entries.iter_mut().for_each(prune),
        _ => {}
    }
}

/// The `subsonic-response` envelope, as JSON or XML. Errors are HTTP 200 too, as clients expect.
fn respond(json: bool, reply: Reply) -> Response {
    let mut body = Map::new();
    body.insert(
        "status".into(),
        if reply.is_ok() { "ok" } else { "failed" }.into(),
    );
    body.insert("version".into(), VERSION.into());
    body.insert("type".into(), "lithium".into());
    body.insert("serverVersion".into(), env!("CARGO_PKG_VERSION").into());
    body.insert("openSubsonic".into(), true.into());
    match reply {
        Ok(Value::Object(fields)) => body.extend(fields),
        Ok(_) => {}
        Err(fail) => {
            body.insert(
                "error".into(),
                json!({ "code": fail.code, "message": fail.message }),
            );
        }
    }
    let mut body = Value::Object(body);
    prune(&mut body);
    if json {
        axum::Json(json!({ "subsonic-response": body })).into_response()
    } else {
        let Value::Object(fields) = body else {
            unreachable!("built as an object")
        };
        (
            [(header::CONTENT_TYPE, "text/xml; charset=utf-8")],
            xml::document("subsonic-response", &fields),
        )
            .into_response()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn forms_decode_and_keep_repeated_keys() {
        let pairs = parse_form("u=b%C3%A9a&id=1&id=2&query=a+b&empty=&flag");
        let params = Params(pairs);
        assert_eq!(params.get("u"), Some("béa"));
        assert_eq!(params.ids("id").unwrap(), [1, 2]);
        assert_eq!(params.get("query"), Some("a b"));
        assert_eq!(params.int("empty").unwrap(), None);
        assert_eq!(params.get("flag"), Some(""));
        assert_eq!(params.required("empty").unwrap_err().code, MISSING);
        assert_eq!(params.id("u").unwrap_err().code, NOT_FOUND);
        assert_eq!(params.int("u").unwrap_err().code, GENERIC);
        assert_eq!(params.count("missing", 20).unwrap(), 20);
        assert_eq!(
            Params(parse_form("size=9000")).count("size", 10).unwrap(),
            500
        );
    }
}
