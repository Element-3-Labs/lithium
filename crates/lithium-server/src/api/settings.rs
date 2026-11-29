//! Server settings (admins).

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson};
use crate::metadata::{self, SETTING_LANGUAGE, SETTING_TMDB_KEY};

#[derive(Debug, Serialize, ToSchema)]
pub struct MetadataSettings {
    /// Whether a TMDB API key is configured. The key itself is never returned.
    pub tmdb_api_key_set: bool,
    /// Metadata language, e.g. `en-US` (used by TMDB).
    pub language: String,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateMetadataSettings {
    /// TMDB API key (v3 key or v4 read token). An empty string removes it.
    pub tmdb_api_key: Option<String>,
    pub language: Option<String>,
}

async fn read(state: &AppState) -> Result<MetadataSettings, ApiError> {
    let settings = metadata::provider_settings(&state.db).await?;
    Ok(MetadataSettings {
        tmdb_api_key_set: settings.tmdb_key.is_some(),
        language: settings.language,
    })
}

/// Metadata provider settings.
#[utoipa::path(
    get,
    path = "/settings/metadata",
    tag = "settings",
    responses((status = 200, body = MetadataSettings), (status = 403, body = crate::error::Problem))
)]
pub async fn get_metadata(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<MetadataSettings>, ApiError> {
    current.require_admin()?;
    Ok(Json(read(&state).await?))
}

/// Updates the TMDB key or language. Setting a key starts matching pending movies.
#[utoipa::path(
    put,
    path = "/settings/metadata",
    tag = "settings",
    request_body = UpdateMetadataSettings,
    responses(
        (status = 200, body = MetadataSettings),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
    )
)]
pub async fn update_metadata(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<UpdateMetadataSettings>,
) -> Result<Json<MetadataSettings>, ApiError> {
    current.require_admin()?;
    if let Some(language) = &body.language {
        let two = |s: &str, case: fn(&char) -> bool| s.len() == 2 && s.chars().all(|c| case(&c));
        let valid = match language.split_once('-') {
            None => two(language, char::is_ascii_lowercase),
            Some((lang, region)) => {
                two(lang, char::is_ascii_lowercase) && two(region, char::is_ascii_uppercase)
            }
        };
        if !valid {
            return Err(ApiError::BadRequest(
                "language must look like en or en-US".into(),
            ));
        }
        metadata::set_setting(&state.db, SETTING_LANGUAGE, Some(language)).await?;
    }
    if let Some(key) = &body.tmdb_api_key {
        let key = key.trim();
        // shortcut: stored in plain text in the database (never returned by the API); see add-metadata design risks.
        metadata::set_setting(
            &state.db,
            SETTING_TMDB_KEY,
            Some(key).filter(|k| !k.is_empty()),
        )
        .await?;
        if !key.is_empty() {
            state.metadata.request();
        }
    }
    Ok(Json(read(&state).await?))
}
