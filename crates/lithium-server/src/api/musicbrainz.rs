//! MusicBrainz for the apps' searches, album and artist pages: asked by the server with Lithium's
//! User-Agent, at the pace and with the retries its own matching uses, and kept six hours so every
//! device asking the same thing gets it at once (a browser can't send the User-Agent MusicBrainz
//! asks for, and each app pacing itself shares nothing).

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::{Query, State};
use axum::http::StatusCode;
use serde_json::Value;

use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::ApiError;

/// The searches and lookups the apps read; nothing else goes through.
const PATHS: [&str; 3] = ["release-group", "artist", "release"];
/// Their parameters (`fmt` is the server's).
const KEYS: [&str; 8] = [
    "query",
    "limit",
    "offset",
    "inc",
    "artist",
    "release-group",
    "type",
    "status",
];
/// How long an answer is kept: MusicBrainz's data changes slowly, and it's often busy.
const LIFETIME: Duration = Duration::from_secs(6 * 60 * 60);
/// Answers kept at most, so the cache stays small.
const KEPT: usize = 2000;

/// Whether `path` is a search (`/artist`) or a lookup by id (`/release-group/<mbid>`).
fn allowed(path: &str) -> bool {
    let mut parts = path.strip_prefix('/').unwrap_or_default().split('/');
    let entity = parts.next().unwrap_or_default();
    let id = parts.next();
    PATHS.contains(&entity)
        && parts.next().is_none()
        && id.is_none_or(|id| {
            id.len() == 36 && id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
        })
}

type Cache = Mutex<HashMap<String, (Instant, Value)>>;
fn cache() -> &'static Cache {
    static CACHE: OnceLock<Cache> = OnceLock::new();
    CACHE.get_or_init(Default::default)
}

/// One MusicBrainz read for the apps: `path` (`/artist`, `/release-group/<mbid>`) and
/// MusicBrainz's own parameters (`query`, `inc`, `limit`…). Its JSON comes back as it is, `null`
/// when MusicBrainz has nothing there.
#[utoipa::path(operation_id = "musicbrainz_get", get, path = "/musicbrainz", tag = "monitoring",
    params(("path" = String, Query, description = "The MusicBrainz path, e.g. /artist")),
    responses(
        (status = 200, description = "MusicBrainz's JSON, null when it has nothing there"),
        (status = 400, description = "Not a MusicBrainz read the apps make", body = crate::error::Problem),
        (status = 503, description = "MusicBrainz is busy, past the server's retries", body = crate::error::Problem),
    ))]
pub async fn get(
    State(state): State<AppState>,
    _current: CurrentUser,
    Query(query): Query<Vec<(String, String)>>,
) -> Result<Json<Value>, ApiError> {
    let mut path = "";
    let mut params = Vec::new();
    for (key, value) in &query {
        match key.as_str() {
            "path" => path = value,
            key if KEYS.contains(&key) => params.push((key, value.as_str())),
            _ => {
                return Err(ApiError::BadRequest(format!(
                    "not a MusicBrainz parameter the apps use: {key}"
                )));
            }
        }
    }
    if !allowed(path) {
        return Err(ApiError::BadRequest(
            "not a MusicBrainz read the apps make".into(),
        ));
    }
    params.sort_unstable();
    params.push(("fmt", "json"));
    let http = &state.metadata.http;
    let url = format!("{}{path}", http.urls.musicbrainz_api);
    let key = format!("{url}?{params:?}");
    if let Some((at, value)) = cache().lock().unwrap().get(&key)
        && at.elapsed() < LIFETIME
    {
        return Ok(Json(value.clone()));
    }
    let request = http.client.get(&url).query(&params);
    let value = http
        .json_limited::<Value>(request, Some(&http.musicbrainz_limit))
        .await
        .map_err(|e| {
            ApiError::Rejected(
                StatusCode::SERVICE_UNAVAILABLE,
                format!("MusicBrainz didn't answer: {e:#}"),
            )
        })?
        .unwrap_or(Value::Null);
    let mut kept = cache().lock().unwrap();
    if kept.len() >= KEPT {
        kept.retain(|_, (at, _)| at.elapsed() < LIFETIME);
        if kept.len() >= KEPT {
            kept.clear();
        }
    }
    kept.insert(key, (Instant::now(), value.clone()));
    Ok(Json(value))
}

#[cfg(test)]
mod tests {
    use super::allowed;

    #[test]
    fn only_searches_and_lookups_go_through() {
        assert!(allowed("/artist"));
        assert!(allowed("/release-group"));
        assert!(allowed("/release"));
        assert!(allowed("/artist/078a9376-3c04-4280-b7d7-b20e158f345d"));
        assert!(allowed(
            "/release-group/078a9376-3c04-4280-b7d7-b20e158f345d"
        ));
        assert!(!allowed("artist"));
        assert!(!allowed("/recording"));
        assert!(!allowed("/artist/abc"));
        assert!(!allowed("/artist/../collection"));
        assert!(!allowed("/artist/078a9376-3c04-4280-b7d7-b20e158f345d/x"));
        assert!(!allowed("/artist/"));
        assert!(!allowed(""));
    }
}
