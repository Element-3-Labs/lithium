//! Doubtful and unmatched titles, for an admin to confirm or fix.

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::api::items::{MatchCandidate, match_verdict};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiQuery};

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct MatchesQuery {
    /// Only this library.
    pub library: Option<i64>,
    /// Page size (default 50, at most 200).
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

/// A title whose match needs a look.
#[derive(Debug, Serialize, ToSchema)]
pub struct DoubtfulMatch {
    pub id: i64,
    pub kind: String,
    pub library_id: i64,
    pub library: String,
    /// The title as matched (or as read from the files when unmatched).
    pub title: String,
    pub year: Option<i64>,
    pub poster_url: Option<String>,
    /// One of the title's files, to see what it really is.
    pub file: Option<String>,
    /// `matched`, `unmatched` or `failed`.
    pub status: String,
    pub confidence: Option<i64>,
    /// Plain-language reasons; empty for an unmatched title.
    pub notes: Vec<String>,
    pub alternative: Option<MatchCandidate>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct DoubtfulMatches {
    pub items: Vec<DoubtfulMatch>,
    /// Across all pages.
    pub total: i64,
}

/// Unmatched and doubtful titles no admin has checked yet, least confident first (admins).
#[utoipa::path(get, path = "/matches", operation_id = "doubtful_matches", tag = "items", params(MatchesQuery),
    responses((status = 200, body = DoubtfulMatches), (status = 403, body = crate::error::Problem)))]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<MatchesQuery>,
) -> Result<Json<DoubtfulMatches>, ApiError> {
    current.require_admin()?;
    let limit = query.limit.unwrap_or(50).clamp(1, 200);
    let offset = query.offset.unwrap_or(0).max(0);
    let filter = "i.kind IN ('movie', 'show', 'artist', 'album') AND i.match_checked = 0
         AND (?1 IS NULL OR i.library_id = ?1)
         AND (i.metadata_status IN ('unmatched', 'failed')
              OR (i.metadata_status = 'matched'
                  AND (i.match_confidence < 60 OR coalesce(i.match_notes, '[]') != '[]')))";
    let total: i64 = sqlx::query_scalar(&format!("SELECT count(*) FROM items i WHERE {filter}"))
        .bind(query.library)
        .fetch_one(&state.db)
        .await?;
    #[allow(clippy::type_complexity)]
    let rows: Vec<(i64, String, i64, String, String, Option<i64>, Option<String>, Option<String>, String, Option<i64>, Option<String>, Option<String>)> =
        sqlx::query_as(&format!(
            "SELECT i.id, i.kind, i.library_id, l.name, i.title, i.year,
                CASE WHEN coalesce(i.local_poster, i.poster, i.poster_remote) IS NOT NULL
                     THEN '/api/v1/items/' || i.id || '/images/poster?v=' || i.local_mtime || '-' || coalesce(i.metadata_updated_at, '') END,
                (SELECT f.path FROM media_files f WHERE f.item_id = i.id
                   OR f.item_id IN (SELECT c.id FROM items c WHERE c.parent_id = i.id)
                   OR f.item_id IN (SELECT e.id FROM items c JOIN items e ON e.parent_id = c.id WHERE c.parent_id = i.id)
                 ORDER BY f.path LIMIT 1),
                i.metadata_status, i.match_confidence, i.match_notes, i.match_alternative
             FROM items i JOIN libraries l ON l.id = i.library_id
             WHERE {filter}
             ORDER BY coalesce(i.match_confidence, -1), i.sort_title, i.id LIMIT ?2 OFFSET ?3"
        ))
        .bind(query.library)
        .bind(limit)
        .bind(offset)
        .fetch_all(&state.db)
        .await?;
    let items = rows
        .into_iter()
        .map(
            |(
                id,
                kind,
                library_id,
                library,
                title,
                year,
                poster_url,
                file,
                status,
                confidence,
                notes,
                alternative,
            )| {
                let (notes, alternative) = match_verdict(notes, alternative);
                DoubtfulMatch {
                    id,
                    kind,
                    library_id,
                    library,
                    title,
                    year,
                    poster_url,
                    file,
                    status,
                    confidence,
                    notes,
                    alternative,
                }
            },
        )
        .collect();
    Ok(Json(DoubtfulMatches { items, total }))
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Checking {
    /// Matches queued to be judged.
    pub items: i64,
}

/// Judges the matches made before scoring existed (or never judged): each is re-fetched and
/// weighed against the provider's other candidates in the background, without being changed.
/// Ids from the person's own .nfo files are left alone (admins).
#[utoipa::path(post, path = "/matches/check", operation_id = "check_matches", tag = "items", params(MatchesQuery),
    responses((status = 202, body = Checking), (status = 403, body = crate::error::Problem)))]
pub async fn check(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<MatchesQuery>,
) -> Result<(axum::http::StatusCode, Json<Checking>), ApiError> {
    current.require_admin()?;
    let queued = sqlx::query(
        "UPDATE items SET metadata_status = 'pending'
         WHERE kind IN ('movie', 'show', 'artist', 'album') AND metadata_status = 'matched'
           AND match_confidence IS NULL AND match_checked = 0 AND local_nfo IS NULL
           AND provider_id IS NOT NULL AND (?1 IS NULL OR library_id = ?1)",
    )
    .bind(query.library)
    .execute(&state.db)
    .await?
    .rows_affected() as i64;
    state.metadata.request();
    Ok((
        axum::http::StatusCode::ACCEPTED,
        Json(Checking { items: queued }),
    ))
}
