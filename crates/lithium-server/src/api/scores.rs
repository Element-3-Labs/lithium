//! Scores of titles that aren't on this server (Discover, search, requests), from OMDb with the
//! owner's key, cached so browsing doesn't spend its daily quota.

use axum::Json;
use axum::extract::State;
use serde::Deserialize;
use tracing::warn;
use utoipa::IntoParams;

use crate::AppState;
use crate::auth::{CurrentUser, NOW};
use crate::error::{ApiError, ApiQuery};
use crate::metadata::{self, details::Score};

/// How long a title's scores are served from the cache.
const FRESH_FOR: &str = "-30 days";

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ScoresQuery {
    /// IMDb id of the title, e.g. `tt0133093`.
    pub imdb: String,
}

/// IMDb, Rotten Tomatoes and Metacritic scores of any title by its IMDb id. Empty when no OMDb
/// key is set, OMDb paused for its daily limit, or it failed.
#[utoipa::path(
    get,
    path = "/scores",
    operation_id = "title_scores",
    tag = "items",
    params(ScoresQuery),
    responses((status = 200, body = Vec<Score>), (status = 400, body = crate::error::Problem))
)]
pub async fn scores(
    State(state): State<AppState>,
    _current: CurrentUser,
    ApiQuery(query): ApiQuery<ScoresQuery>,
) -> Result<Json<Vec<Score>>, ApiError> {
    let imdb = query.imdb.trim();
    if !is_imdb_id(imdb) {
        return Err(ApiError::BadRequest(
            "imdb must be an IMDb id like tt0133093".into(),
        ));
    }
    let cached: Option<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT scores FROM provider_scores WHERE imdb = ?
         AND fetched_at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '{FRESH_FOR}')"
    )))
    .bind(imdb)
    .fetch_optional(&state.db)
    .await?;
    if let Some(scores) = cached.and_then(|s| serde_json::from_str(&s).ok()) {
        return Ok(Json(scores));
    }
    let Some(key) = metadata::provider_settings(&state.db).await?.omdb_key else {
        return Ok(Json(Vec::new()));
    };
    let scores = match state.metadata.omdb_scores(&key, imdb).await {
        Ok(Some(scores)) => scores,
        Ok(None) => return Ok(Json(Vec::new())),
        Err(e) => {
            warn!("OMDb scores of {imdb}: {e:#}");
            return Ok(Json(Vec::new()));
        }
    };
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO provider_scores (imdb, scores, fetched_at) VALUES (?, ?, {NOW})
         ON CONFLICT(imdb) DO UPDATE SET scores = excluded.scores, fetched_at = excluded.fetched_at"
    )))
    .bind(imdb)
    .bind(serde_json::to_string(&scores).map_err(|e| ApiError::Internal(e.into()))?)
    .execute(&state.db)
    .await?;
    Ok(Json(scores))
}

/// `tt` and 5 to 10 digits.
fn is_imdb_id(id: &str) -> bool {
    id.strip_prefix("tt")
        .is_some_and(|d| (5..=10).contains(&d.len()) && d.bytes().all(|b| b.is_ascii_digit()))
}

#[cfg(test)]
mod tests {
    use super::is_imdb_id;

    #[test]
    fn imdb_ids() {
        assert!(is_imdb_id("tt0133093"));
        assert!(is_imdb_id("tt12345"));
        assert!(!is_imdb_id("tt1234"));
        assert!(!is_imdb_id("nm0000206"));
        assert!(!is_imdb_id("tt01330x3"));
        assert!(!is_imdb_id("tt12345678901"));
    }
}
