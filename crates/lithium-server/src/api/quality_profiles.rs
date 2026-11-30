//! Quality profiles (admins).

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use sqlx::types::Json as DbJson;
use utoipa::ToSchema;

use crate::AppState;
use crate::acquire::decide::{PreferredTerm, ProfileRules};
use crate::acquire::quality;
use crate::api::session::is_unique_violation;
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
    pub min_mb_per_hour: Option<i64>,
    pub max_mb_per_hour: Option<i64>,
    pub min_seeders: i64,
    #[schema(value_type = Vec<PreferredTerm>)]
    pub preferred: DbJson<Vec<PreferredTerm>>,
    #[schema(value_type = Vec<String>)]
    pub rejected: DbJson<Vec<String>>,
    /// Libraries using it by default.
    pub used_by: i64,
}

impl QualityProfile {
    pub fn rules(&self) -> ProfileRules {
        ProfileRules {
            qualities: self.qualities.0.clone(),
            cutoff: self.cutoff.clone(),
            languages: self.languages.0.clone(),
            min_mb_per_hour: self.min_mb_per_hour,
            max_mb_per_hour: self.max_mb_per_hour,
            min_seeders: self.min_seeders,
            preferred: self.preferred.0.clone(),
            rejected: self.rejected.0.clone(),
        }
    }
}

const COLUMNS: &str = "id, name, qualities, cutoff, languages, min_mb_per_hour, max_mb_per_hour, min_seeders,
    preferred, rejected, (SELECT count(*) FROM libraries l WHERE l.quality_profile_id = quality_profiles.id) AS used_by";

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
    pub min_mb_per_hour: Option<i64>,
    pub max_mb_per_hour: Option<i64>,
    #[serde(default = "one")]
    pub min_seeders: i64,
    #[serde(default)]
    pub preferred: Vec<PreferredTerm>,
    #[serde(default)]
    pub rejected: Vec<String>,
}

fn one() -> i64 {
    1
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
    if let (Some(min), Some(max)) = (input.min_mb_per_hour, input.max_mb_per_hour)
        && min > max
    {
        return bad("the minimum size is larger than the maximum");
    }
    if input.min_seeders < 0 {
        return bad("min_seeders can't be negative");
    }
    Ok(())
}

pub async fn find(state: &AppState, id: i64) -> Result<QualityProfile, ApiError> {
    sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM quality_profiles WHERE id = ?"
    ))
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)
}

fn json<T: Serialize>(value: &T) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "[]".into())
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
    current: CurrentUser,
) -> Result<Json<Vec<QualityProfile>>, ApiError> {
    current.require_admin()?;
    Ok(Json(
        sqlx::query_as(&format!(
            "SELECT {COLUMNS} FROM quality_profiles ORDER BY id"
        ))
        .fetch_all(&state.db)
        .await?,
    ))
}

/// Adds a quality profile.
#[utoipa::path(operation_id = "create_quality_profile", post, path = "/quality-profiles", tag = "acquisition", request_body = ProfileInput,
    responses((status = 201, body = QualityProfile), (status = 400, body = crate::error::Problem), (status = 409, body = crate::error::Problem)))]
pub async fn create(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(input): ApiJson<ProfileInput>,
) -> Result<(StatusCode, Json<QualityProfile>), ApiError> {
    current.require_admin()?;
    validate(&input)?;
    let id: i64 = sqlx::query_scalar(&format!(
        "INSERT INTO quality_profiles (name, qualities, cutoff, languages, min_mb_per_hour, max_mb_per_hour, min_seeders,
                                       preferred, rejected, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, {NOW}) RETURNING id"
    ))
    .bind(input.name.trim())
    .bind(json(&input.qualities))
    .bind(&input.cutoff)
    .bind(json(&input.languages))
    .bind(input.min_mb_per_hour)
    .bind(input.max_mb_per_hour)
    .bind(input.min_seeders)
    .bind(json(&input.preferred))
    .bind(json(&input.rejected))
    .fetch_one(&state.db)
    .await
    .map_err(|e| if is_unique_violation(&e) { ApiError::Conflict("a profile with this name exists".into()) } else { e.into() })?;
    Ok((StatusCode::CREATED, Json(find(&state, id).await?)))
}

/// Replaces a quality profile.
#[utoipa::path(operation_id = "update_quality_profile", put, path = "/quality-profiles/{id}", tag = "acquisition",
    params(("id" = i64, Path, description = "Profile id")), request_body = ProfileInput,
    responses((status = 200, body = QualityProfile), (status = 400, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn update(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(input): ApiJson<ProfileInput>,
) -> Result<Json<QualityProfile>, ApiError> {
    current.require_admin()?;
    validate(&input)?;
    find(&state, id).await?;
    sqlx::query(
        "UPDATE quality_profiles SET name = ?, qualities = ?, cutoff = ?, languages = ?, min_mb_per_hour = ?,
            max_mb_per_hour = ?, min_seeders = ?, preferred = ?, rejected = ? WHERE id = ?",
    )
    .bind(input.name.trim())
    .bind(json(&input.qualities))
    .bind(&input.cutoff)
    .bind(json(&input.languages))
    .bind(input.min_mb_per_hour)
    .bind(input.max_mb_per_hour)
    .bind(input.min_seeders)
    .bind(json(&input.preferred))
    .bind(json(&input.rejected))
    .bind(id)
    .execute(&state.db)
    .await
    .map_err(|e| if is_unique_violation(&e) { ApiError::Conflict("a profile with this name exists".into()) } else { e.into() })?;
    Ok(Json(find(&state, id).await?))
}

/// Removes a quality profile no library uses.
#[utoipa::path(operation_id = "delete_quality_profile", delete, path = "/quality-profiles/{id}", tag = "acquisition",
    params(("id" = i64, Path, description = "Profile id")),
    responses((status = 204, description = "Removed"), (status = 404, body = crate::error::Problem), (status = 409, description = "In use", body = crate::error::Problem)))]
pub async fn delete(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    current.require_admin()?;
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
