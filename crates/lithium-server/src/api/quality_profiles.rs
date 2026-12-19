//! Quality profiles (admins).

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::types::Json as DbJson;
use utoipa::ToSchema;

use crate::AppState;
use crate::acquire::decide::{CODECS, HDR, PreferredTerm, ProfileRules};
use crate::acquire::quality;
use crate::api::session::is_unique_violation;
use crate::auth::Admin;
use crate::auth::{CurrentUser, NOW};
use crate::error::{ApiError, ApiJson, ApiPath};

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct QualityProfile {
    pub id: i64,
    pub name: String,
    #[schema(value_type = Vec<String>)]
    pub qualities: DbJson<Vec<String>>,
    pub cutoff: String,
    #[schema(value_type = Vec<String>)]
    pub languages: DbJson<Vec<String>>,
    /// Size limits in MB: a movie, one episode, an album.
    pub movie_min_mb: Option<i64>,
    pub movie_max_mb: Option<i64>,
    pub episode_min_mb: Option<i64>,
    pub episode_max_mb: Option<i64>,
    pub album_min_mb: Option<i64>,
    pub album_max_mb: Option<i64>,
    pub min_seeders: i64,
    /// Automatic grabs need at least this confidence (0–100).
    pub min_confidence: i64,
    /// Hours to wait for a release at the cutoff once a fitting one appears.
    pub delay_hours: i64,
    pub max_age_days: Option<i64>,
    #[schema(value_type = Vec<PreferredTerm>)]
    pub preferred: DbJson<Vec<PreferredTerm>>,
    #[schema(value_type = Vec<String>)]
    pub rejected: DbJson<Vec<String>>,
    #[schema(value_type = Vec<String>)]
    pub required: DbJson<Vec<String>>,
    #[schema(value_type = Vec<String>)]
    pub groups_preferred: DbJson<Vec<String>>,
    #[schema(value_type = Vec<String>)]
    pub groups_blocked: DbJson<Vec<String>>,
    #[schema(value_type = Vec<String>)]
    pub codecs_blocked: DbJson<Vec<String>>,
    #[schema(value_type = Vec<String>)]
    pub hdr_blocked: DbJson<Vec<String>>,
    /// Libraries using it by default.
    pub used_by: i64,
}

impl QualityProfile {
    pub fn rules(&self) -> ProfileRules {
        ProfileRules {
            qualities: self.qualities.0.clone(),
            cutoff: self.cutoff.clone(),
            languages: self.languages.0.clone(),
            movie_min_mb: self.movie_min_mb,
            movie_max_mb: self.movie_max_mb,
            episode_min_mb: self.episode_min_mb,
            episode_max_mb: self.episode_max_mb,
            album_min_mb: self.album_min_mb,
            album_max_mb: self.album_max_mb,
            min_seeders: self.min_seeders,
            min_confidence: self.min_confidence,
            delay_hours: self.delay_hours,
            max_age_days: self.max_age_days,
            preferred: self.preferred.0.clone(),
            rejected: self.rejected.0.clone(),
            required: self.required.0.clone(),
            groups_preferred: self.groups_preferred.0.clone(),
            groups_blocked: self.groups_blocked.0.clone(),
            codecs_blocked: self.codecs_blocked.0.clone(),
            hdr_blocked: self.hdr_blocked.0.clone(),
        }
    }
}

const COLUMNS: &str = "id, name, qualities, cutoff, languages, movie_min_mb, movie_max_mb, episode_min_mb,
    episode_max_mb, album_min_mb, album_max_mb, min_seeders, min_confidence, delay_hours, max_age_days, preferred,
    rejected, required, groups_preferred, groups_blocked, codecs_blocked, hdr_blocked, (SELECT count(*) FROM libraries l WHERE l.quality_profile_id = quality_profiles.id) AS used_by";

/// A rung of the quality ladder, lowest first.
#[derive(Debug, Serialize, ToSchema)]
pub struct QualityLevel {
    pub id: String,
    pub label: String,
    /// Music quality (FLAC, MP3…), as opposed to video.
    pub audio: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ProfileInput {
    pub name: String,
    pub qualities: Vec<String>,
    pub cutoff: String,
    #[serde(default)]
    pub languages: Vec<String>,
    pub movie_min_mb: Option<i64>,
    pub movie_max_mb: Option<i64>,
    pub episode_min_mb: Option<i64>,
    pub episode_max_mb: Option<i64>,
    pub album_min_mb: Option<i64>,
    pub album_max_mb: Option<i64>,
    #[serde(default = "one")]
    pub min_seeders: i64,
    #[serde(default = "seventy")]
    pub min_confidence: i64,
    #[serde(default)]
    pub delay_hours: i64,
    pub max_age_days: Option<i64>,
    #[serde(default)]
    pub preferred: Vec<PreferredTerm>,
    #[serde(default)]
    pub rejected: Vec<String>,
    #[serde(default)]
    pub required: Vec<String>,
    #[serde(default)]
    pub groups_preferred: Vec<String>,
    #[serde(default)]
    pub groups_blocked: Vec<String>,
    /// Ids: h264, hevc, av1, vc1, mpeg2, xvid.
    #[serde(default)]
    pub codecs_blocked: Vec<String>,
    /// Ids: dv-only (Dolby Vision without HDR10), dv, hdr10plus, hlg.
    #[serde(default)]
    pub hdr_blocked: Vec<String>,
}

fn one() -> i64 {
    1
}

fn seventy() -> i64 {
    70
}

fn validate(input: &ProfileInput) -> Result<(), ApiError> {
    let bad = |m: &str| Err(ApiError::BadRequest(m.into()));
    if !(1..=60).contains(&input.name.trim().chars().count()) {
        return bad("name must be 1 to 60 characters");
    }
    if input.qualities.is_empty()
        || input
            .qualities
            .iter()
            .any(|q| !quality::LADDER.contains(&q.as_str()))
    {
        return bad("qualities must list known quality ids");
    }
    if !input.qualities.contains(&input.cutoff) {
        return bad("the cutoff must be one of the allowed qualities");
    }
    if input
        .languages
        .iter()
        .any(|l| l.len() != 3 || !l.chars().all(|c| c.is_ascii_lowercase()))
    {
        return bad("languages are three-letter ISO 639-2 codes");
    }
    for (min, max) in [
        (input.movie_min_mb, input.movie_max_mb),
        (input.episode_min_mb, input.episode_max_mb),
        (input.album_min_mb, input.album_max_mb),
    ] {
        if min.into_iter().chain(max).any(|mb| mb < 0) {
            return bad("sizes can't be negative");
        }
        if let (Some(min), Some(max)) = (min, max)
            && min > max
        {
            return bad("the minimum size is larger than the maximum");
        }
    }
    if input.min_seeders < 0 {
        return bad("min_seeders can't be negative");
    }
    if !(0..=100).contains(&input.min_confidence) {
        return bad("min_confidence must be 0 to 100");
    }
    if !(0..=720).contains(&input.delay_hours) {
        return bad("delay_hours must be 0 to 720");
    }
    if input.max_age_days.is_some_and(|d| d < 1) {
        return bad("max_age_days must be at least 1");
    }
    if input
        .codecs_blocked
        .iter()
        .any(|c| !CODECS.iter().any(|(id, _)| id == c))
    {
        return bad("codecs_blocked must list known codec ids");
    }
    if input
        .hdr_blocked
        .iter()
        .any(|h| !HDR.iter().any(|(id, _)| id == h))
    {
        return bad("hdr_blocked must list known HDR ids");
    }
    Ok(())
}

pub async fn find(state: &AppState, id: i64) -> Result<QualityProfile, ApiError> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {COLUMNS} FROM quality_profiles WHERE id = ?"
    )))
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)
}

fn json<T: Serialize>(value: &T) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "[]".into())
}

/// Binds a profile's fields, in the order the insert and the update list them.
macro_rules! bind_profile {
    ($query:expr, $input:expr) => {
        $query
            .bind($input.name.trim())
            .bind(json(&$input.qualities))
            .bind(&$input.cutoff)
            .bind(json(&$input.languages))
            .bind($input.movie_min_mb)
            .bind($input.movie_max_mb)
            .bind($input.episode_min_mb)
            .bind($input.episode_max_mb)
            .bind($input.album_min_mb)
            .bind($input.album_max_mb)
            .bind($input.min_seeders)
            .bind($input.min_confidence)
            .bind($input.delay_hours)
            .bind($input.max_age_days)
            .bind(json(&$input.preferred))
            .bind(json(&$input.rejected))
            .bind(json(&$input.required))
            .bind(json(&$input.groups_preferred))
            .bind(json(&$input.groups_blocked))
            .bind(json(&$input.codecs_blocked))
            .bind(json(&$input.hdr_blocked))
    };
}

/// The quality ladder, lowest first.
#[utoipa::path(operation_id = "list_qualities", get, path = "/qualities", tag = "acquisition",
    responses((status = 200, body = Vec<QualityLevel>)))]
pub async fn qualities(_current: CurrentUser) -> Json<Vec<QualityLevel>> {
    Json(
        quality::LADDER
            .iter()
            .filter(|q| **q != "unknown")
            .map(|q| QualityLevel {
                id: (*q).to_owned(),
                label: quality::label(q),
                audio: quality::is_audio(q),
            })
            .collect(),
    )
}

/// All quality profiles.
#[utoipa::path(operation_id = "list_quality_profiles", get, path = "/quality-profiles", tag = "acquisition",
    responses((status = 200, body = Vec<QualityProfile>), (status = 403, body = crate::error::Problem)))]
pub async fn list(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<Vec<QualityProfile>>, ApiError> {
    Ok(Json(
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {COLUMNS} FROM quality_profiles ORDER BY id"
        )))
        .fetch_all(&state.db)
        .await?,
    ))
}

/// Adds a quality profile.
#[utoipa::path(operation_id = "create_quality_profile", post, path = "/quality-profiles", tag = "acquisition", request_body = ProfileInput,
    responses((status = 201, body = QualityProfile), (status = 400, body = crate::error::Problem), (status = 409, body = crate::error::Problem)))]
pub async fn create(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(input): ApiJson<ProfileInput>,
) -> Result<(StatusCode, Json<QualityProfile>), ApiError> {
    validate(&input)?;
    let query = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO quality_profiles (name, qualities, cutoff, languages, movie_min_mb, movie_max_mb, episode_min_mb,
             episode_max_mb, album_min_mb, album_max_mb, min_seeders, min_confidence, delay_hours, max_age_days,
             preferred, rejected, required, groups_preferred, groups_blocked, codecs_blocked, hdr_blocked, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, {NOW}) RETURNING id"
    )));
    let id: i64 = bind_profile!(query, input)
        .fetch_one(&state.db)
        .await
        .map_err(|e| {
            if is_unique_violation(&e) {
                ApiError::Conflict("a profile with this name exists".into())
            } else {
                e.into()
            }
        })?;
    Ok((StatusCode::CREATED, Json(find(&state, id).await?)))
}

/// Replaces a quality profile.
#[utoipa::path(operation_id = "update_quality_profile", put, path = "/quality-profiles/{id}", tag = "acquisition",
    params(("id" = i64, Path, description = "Profile id")), request_body = ProfileInput,
    responses((status = 200, body = QualityProfile), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn update(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(input): ApiJson<ProfileInput>,
) -> Result<Json<QualityProfile>, ApiError> {
    validate(&input)?;
    find(&state, id).await?;
    let query = sqlx::query(
        "UPDATE quality_profiles SET name = ?, qualities = ?, cutoff = ?, languages = ?, movie_min_mb = ?,
            movie_max_mb = ?, episode_min_mb = ?, episode_max_mb = ?, album_min_mb = ?, album_max_mb = ?,
            min_seeders = ?, min_confidence = ?, delay_hours = ?, max_age_days = ?, preferred = ?, rejected = ?,
            required = ?, groups_preferred = ?, groups_blocked = ?, codecs_blocked = ?, hdr_blocked = ? WHERE id = ?",
    );
    bind_profile!(query, input)
        .bind(id)
        .execute(&state.db)
        .await
        .map_err(|e| {
            if is_unique_violation(&e) {
                ApiError::Conflict("a profile with this name exists".into())
            } else {
                e.into()
            }
        })?;
    Ok(Json(find(&state, id).await?))
}

/// Removes a quality profile no library uses.
#[utoipa::path(operation_id = "delete_quality_profile", delete, path = "/quality-profiles/{id}", tag = "acquisition",
    params(("id" = i64, Path, description = "Profile id")),
    responses((status = 204, description = "Removed"), (status = 404, body = crate::error::Problem), (status = 409, description = "In use", body = crate::error::Problem)))]
pub async fn delete(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    let profile = find(&state, id).await?;
    if profile.used_by > 0 {
        return Err(ApiError::Conflict(format!(
            "{} uses this profile; pick another one for it first",
            crate::library::plural_libraries(profile.used_by)
        )));
    }
    sqlx::query("DELETE FROM quality_profiles WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
