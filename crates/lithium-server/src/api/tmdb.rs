//! TMDB for Discover, with the key entered in Settings → Posters and info: the apps read movies,
//! shows and their details through here, and the key never leaves the server.

use axum::Json;
use axum::extract::{Query, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::Serialize;
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::ApiError;
use crate::metadata::provider_settings;

/// The TMDB lists and lookups Discover and Search read (`watch`: the region's streaming
/// services); nothing else goes through.
const ALLOWED: [&str; 8] = [
    "discover", "search", "movie", "tv", "find", "genre", "trending", "watch",
];

/// Whether `path` is one of Discover's TMDB reads (`/movie/603`, `/trending/tv/week`).
fn allowed(path: &str) -> bool {
    let Some(rest) = path.strip_prefix('/') else {
        return false;
    };
    let first = rest.split('/').next().unwrap_or_default();
    ALLOWED.contains(&first)
        && rest.split('/').all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        })
}

#[derive(Debug, Serialize, ToSchema)]
pub struct TmdbStatus {
    /// The server has a TMDB key: Discover can read movies through it.
    pub available: bool,
}

/// Whether this server reads TMDB for Discover (it has a key).
#[utoipa::path(operation_id = "tmdb_status", get, path = "/tmdb/status", tag = "monitoring",
    responses((status = 200, body = TmdbStatus)))]
pub async fn status(
    State(state): State<AppState>,
    _current: CurrentUser,
) -> Result<Json<TmdbStatus>, ApiError> {
    let settings = provider_settings(&state.db).await?;
    Ok(Json(TmdbStatus {
        available: settings.tmdb_key.is_some(),
    }))
}

/// One TMDB read for Discover, with the server's key: `path` (`/movie/603`) and TMDB's own query
/// parameters (`language`, `page`, `append_to_response`…). TMDB's answer comes back as it is.
#[utoipa::path(operation_id = "tmdb_get", get, path = "/tmdb", tag = "monitoring",
    params(("path" = String, Query, description = "The TMDB path, e.g. /movie/603")),
    responses(
        (status = 200, description = "TMDB's JSON"),
        (status = 400, description = "Not a path Discover reads", body = crate::error::Problem),
        (status = 404, description = "No TMDB key on this server", body = crate::error::Problem),
    ))]
pub async fn get(
    State(state): State<AppState>,
    _current: CurrentUser,
    Query(query): Query<Vec<(String, String)>>,
) -> Result<Response, ApiError> {
    let path = query
        .iter()
        .find(|(k, _)| k == "path")
        .map(|(_, v)| v.as_str())
        .unwrap_or_default();
    if !allowed(path) {
        return Err(ApiError::BadRequest(
            "not a TMDB path Discover reads".into(),
        ));
    }
    let key = provider_settings(&state.db)
        .await?
        .tmdb_key
        .ok_or(ApiError::NotFound)?;
    let http = &state.metadata.http;
    let params: Vec<&(String, String)> = query
        .iter()
        .filter(|(k, _)| k != "path" && k != "api_key")
        .collect();
    let mut request = http
        .client
        .get(format!("{}{path}", http.urls.tmdb_api))
        .query(&params);
    // v3 keys go as `api_key`, v4 read tokens as bearer.
    request = if key.len() > 40 {
        request.bearer_auth(&key)
    } else {
        request.query(&[("api_key", &key)])
    };
    let answer = request.send().await.map_err(|e| {
        ApiError::Rejected(
            StatusCode::BAD_GATEWAY,
            format!("TMDB can't be reached: {e}"),
        )
    })?;
    let status = StatusCode::from_u16(answer.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let body = answer.bytes().await.map_err(|e| {
        ApiError::Rejected(
            StatusCode::BAD_GATEWAY,
            format!("TMDB can't be reached: {e}"),
        )
    })?;
    Ok((status, [(header::CONTENT_TYPE, "application/json")], body).into_response())
}

#[cfg(test)]
mod tests {
    use super::allowed;

    #[test]
    fn only_discovers_reads_go_through() {
        assert!(allowed("/movie/603"));
        assert!(allowed("/trending/tv/week"));
        assert!(allowed("/movie/now_playing"));
        assert!(allowed("/find/tt0133093"));
        assert!(allowed("/watch/providers/movie"));
        assert!(allowed("/tv/1396/watch/providers"));
        assert!(!allowed("movie/603"));
        assert!(!allowed("/account/1"));
        assert!(!allowed("/movie/../account"));
        assert!(!allowed("/movie//603"));
        assert!(!allowed("/movie/603?api_key=x"));
        assert!(!allowed(""));
    }
}
