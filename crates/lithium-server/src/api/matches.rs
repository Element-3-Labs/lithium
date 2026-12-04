//! Doubtful and unmatched titles, for an admin to confirm or fix.

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::api::items::{MatchCandidate, match_verdict};
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiQuery};
use crate::metadata::{SETTING_MATCHING_AI_MODEL, set_setting, setting};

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
    /// Of them, titles nothing was found for (what AI help can be asked about).
    pub unmatched: i64,
    /// Titles waiting to be matched now (new ones, an AI run).
    pub matching: i64,
    /// Matches waiting to be judged ("Look for wrong matches").
    pub checking: i64,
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
    let filter = "i.kind IN ('movie', 'show', 'artist', 'album') AND i.match_checked = 0
         AND (?1 IS NULL OR i.library_id = ?1)
         AND (i.metadata_status IN ('unmatched', 'failed')
              OR (i.metadata_status = 'matched'
                  AND (i.match_confidence < 60 OR coalesce(i.match_notes, '[]') != '[]')))";
    let total: i64 = sqlx::query_scalar(&format!("SELECT count(*) FROM items i WHERE {filter}"))
        .bind(query.library)
        .fetch_one(&state.db)
        .await?;
    let (unmatched, matching, checking): (i64, i64, i64) = sqlx::query_as(
        "SELECT coalesce(sum(metadata_status = 'unmatched'), 0),
                coalesce(sum(metadata_status = 'pending' AND match_check = 0), 0),
                coalesce(sum(metadata_status = 'pending' AND match_check = 1), 0)
         FROM items WHERE kind IN ('movie', 'show', 'artist', 'album') AND (?1 IS NULL OR library_id = ?1)",
    )
    .bind(query.library)
    .fetch_one(&state.db)
    .await?;
    let items = titles(
        &state,
        filter,
        "coalesce(i.match_confidence, -1), i.sort_title, i.id",
        "i.match_confidence",
        &query,
    )
    .await?;
    Ok(Json(DoubtfulMatches {
        items,
        total,
        unmatched,
        matching,
        checking,
    }))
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
    state
        .jobs
        .asked_by(crate::metadata::JOB_CHECKING, &current.user.display_name);
    let queued = sqlx::query(
        "UPDATE items SET metadata_status = 'pending', match_check = 1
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

/// The AI model that helps matching.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct MatchingAi {
    /// None: matching works without AI.
    pub model_id: Option<i64>,
}

/// Which AI model helps matching (admins).
#[utoipa::path(get, path = "/matches/ai", operation_id = "get_matching_ai", tag = "items",
    responses((status = 200, body = MatchingAi), (status = 403, body = crate::error::Problem)))]
pub async fn get_ai(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<MatchingAi>, ApiError> {
    current.require_admin()?;
    let model_id = setting(&state.db, SETTING_MATCHING_AI_MODEL)
        .await?
        .and_then(|id| id.parse().ok());
    Ok(Json(MatchingAi { model_id }))
}

/// Chooses the AI model that helps matching, or none (admins).
#[utoipa::path(put, path = "/matches/ai", operation_id = "set_matching_ai", tag = "items",
    request_body = MatchingAi,
    responses((status = 200, body = MatchingAi), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn set_ai(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<MatchingAi>,
) -> Result<Json<MatchingAi>, ApiError> {
    current.require_admin()?;
    if let Some(id) = body.model_id {
        let exists: bool =
            sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM ai_models WHERE id = ?)")
                .bind(id)
                .fetch_one(&state.db)
                .await?;
        if !exists {
            return Err(ApiError::BadRequest("no such model".into()));
        }
    }
    set_setting(
        &state.db,
        SETTING_MATCHING_AI_MODEL,
        body.model_id.map(|id| id.to_string()).as_deref(),
    )
    .await?;
    Ok(Json(body))
}

/// Queues the unmatched titles to be matched again with the AI model's help, even those it
/// already saw (admins). Needs a model chosen.
#[utoipa::path(post, path = "/matches/ai/run", operation_id = "run_matching_ai", tag = "items", params(MatchesQuery),
    responses((status = 202, body = Checking), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn run_ai(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<MatchesQuery>,
) -> Result<(axum::http::StatusCode, Json<Checking>), ApiError> {
    current.require_admin()?;
    if setting(&state.db, SETTING_MATCHING_AI_MODEL)
        .await?
        .is_none()
    {
        return Err(ApiError::BadRequest(
            "choose a model to help matching first".into(),
        ));
    }
    state
        .jobs
        .asked_by(crate::metadata::JOB_MATCHING, &current.user.display_name);
    let queued = sqlx::query(
        "UPDATE items SET metadata_status = 'pending', ai_tried = NULL
         WHERE kind IN ('movie', 'show', 'artist', 'album') AND metadata_status = 'unmatched'
           AND (?1 IS NULL OR library_id = ?1)",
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

/// Titles matching `filter` (on `items i`, `?1` the library), ordered by `order`, a page of them,
/// `confidence` as their confidence.
async fn titles(
    state: &AppState,
    filter: &str,
    order: &str,
    confidence: &str,
    query: &MatchesQuery,
) -> Result<Vec<DoubtfulMatch>, ApiError> {
    let poster = crate::api::items::poster_url("i");
    #[allow(clippy::type_complexity)]
    let rows: Vec<(i64, String, i64, String, String, Option<i64>, Option<String>, Option<String>, String, Option<i64>, Option<String>, Option<String>)> =
        sqlx::query_as(&format!(
            "SELECT i.id, i.kind, i.library_id, l.name, i.title, i.year,
                {poster},
                (SELECT f.path FROM media_files f WHERE f.item_id = i.id
                   OR f.item_id IN (SELECT c.id FROM items c WHERE c.parent_id = i.id)
                   OR f.item_id IN (SELECT e.id FROM items c JOIN items e ON e.parent_id = c.id WHERE c.parent_id = i.id)
                 ORDER BY f.path LIMIT 1),
                i.metadata_status, {confidence}, i.match_notes, i.match_alternative
             FROM items i JOIN libraries l ON l.id = i.library_id
             WHERE {filter}
             ORDER BY {order} LIMIT ?2 OFFSET ?3"
        ))
        .bind(query.library)
        .bind(query.limit.unwrap_or(50).clamp(1, 200))
        .bind(query.offset.unwrap_or(0).max(0))
        .fetch_all(&state.db)
        .await?;
    Ok(rows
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
        .collect())
}

/// AI matches no admin has checked yet, most confident first, and every one's confidence (to
/// count what a threshold covers).
#[derive(Debug, Serialize, ToSchema)]
pub struct AiMatches {
    /// `confidence` is the AI match's.
    pub items: Vec<DoubtfulMatch>,
    pub total: i64,
    /// Every listed match's confidence, highest first.
    pub confidences: Vec<i64>,
}

const AI_MATCHED: &str =
    "i.ai_confidence IS NOT NULL AND i.match_checked = 0 AND i.metadata_status = 'matched'
     AND (?1 IS NULL OR i.library_id = ?1)";

/// The AI matches to review, most confident first (admins).
#[utoipa::path(get, path = "/matches/ai/review", operation_id = "ai_matches", tag = "items", params(MatchesQuery),
    responses((status = 200, body = AiMatches), (status = 403, body = crate::error::Problem)))]
pub async fn ai_matches(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<MatchesQuery>,
) -> Result<Json<AiMatches>, ApiError> {
    current.require_admin()?;
    let confidences: Vec<i64> = sqlx::query_scalar(&format!(
        "SELECT i.ai_confidence FROM items i WHERE {AI_MATCHED} ORDER BY i.ai_confidence DESC"
    ))
    .bind(query.library)
    .fetch_all(&state.db)
    .await?;
    let items = titles(
        &state,
        AI_MATCHED,
        "i.ai_confidence DESC, i.sort_title, i.id",
        "i.ai_confidence",
        &query,
    )
    .await?;
    Ok(Json(AiMatches {
        items,
        total: confidences.len() as i64,
        confidences,
    }))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ValidateAiMatches {
    /// Every AI match from this confidence up.
    pub at_least: i64,
    /// Only this library.
    pub library: Option<i64>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Validated {
    pub items: i64,
}

/// Marks the AI matches from `at_least` up as right, and saves each next to its media in the
/// background, like Confirm (admins).
#[utoipa::path(post, path = "/matches/ai/validate", operation_id = "validate_ai_matches", tag = "items",
    request_body = ValidateAiMatches,
    responses((status = 200, body = Validated), (status = 403, body = crate::error::Problem)))]
pub async fn validate_ai(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<ValidateAiMatches>,
) -> Result<Json<Validated>, ApiError> {
    current.require_admin()?;
    let ids: Vec<i64> = sqlx::query_scalar(&format!(
        "UPDATE items SET match_checked = 1
         WHERE id IN (SELECT i.id FROM items i WHERE {AI_MATCHED} AND i.ai_confidence >= ?2)
         RETURNING id"
    ))
    .bind(body.library)
    .bind(body.at_least)
    .fetch_all(&state.db)
    .await?;
    let count = ids.len() as i64;
    let metadata = state.metadata.clone();
    tokio::spawn(async move {
        for id in ids {
            if let Err(e) = metadata.save_fix(id).await {
                tracing::warn!(item = id, "saving a validated match: {e:#}");
            }
        }
    });
    Ok(Json(Validated { items: count }))
}
