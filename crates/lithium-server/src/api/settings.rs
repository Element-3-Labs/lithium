//! Server settings (admins).

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::Admin;
use crate::auth::{self};
use crate::error::{ApiError, ApiJson};
use crate::metadata::{
    self, SETTING_LANGUAGE, SETTING_OMDB_KEY, SETTING_TMDB_KEY, SETTING_TVDB_KEY, SETTING_TVDB_PIN,
};

#[derive(Debug, Serialize, ToSchema)]
pub struct MetadataSettings {
    /// Whether a TMDB API key is configured. The key itself is never returned.
    pub tmdb_api_key_set: bool,
    /// Metadata language, e.g. `en-US` (used by TMDB).
    pub language: String,
    /// Whether a TheTVDB API key is configured (optional: show cast and ratings).
    pub tvdb_api_key_set: bool,
    /// Whether a TheTVDB subscriber PIN is configured.
    pub tvdb_pin_set: bool,
    /// Whether an OMDb API key is configured (optional: IMDb, Rotten Tomatoes, Metacritic scores).
    pub omdb_api_key_set: bool,
    /// Movies and shows OMDb can score (they have an IMDb id).
    pub omdb_total: i64,
    /// Those it has scored so far (the rest come within its daily limit).
    pub omdb_scored: i64,
    /// Until when OMDb is paused after refusing the key or reaching its daily limit (RFC 3339).
    pub omdb_paused_until: Option<String>,
    /// Whether a Last.fm API key and secret are configured (people can then link Last.fm).
    pub lastfm_api_key_set: bool,
    /// Whether a Trakt app (client id and secret) is configured (people can then link Trakt).
    pub trakt_set: bool,
    /// Whether a Simkl app (client id) is configured (people can then link Simkl).
    pub simkl_set: bool,
}

/// Keys are write-only: send one to set it, an empty string to remove it.
#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateMetadataSettings {
    /// TMDB API key (v3 key or v4 read token).
    pub tmdb_api_key: Option<String>,
    pub language: Option<String>,
    pub tvdb_api_key: Option<String>,
    pub tvdb_pin: Option<String>,
    pub omdb_api_key: Option<String>,
    pub lastfm_api_key: Option<String>,
    pub lastfm_api_secret: Option<String>,
    pub trakt_client_id: Option<String>,
    pub trakt_client_secret: Option<String>,
    pub simkl_client_id: Option<String>,
}

async fn read(state: &AppState) -> Result<MetadataSettings, ApiError> {
    let settings = metadata::provider_settings(&state.db).await?;
    let (omdb_total, omdb_scored): (i64, i64) = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT count(*), coalesce(sum(omdb_checked_at IS NOT NULL), 0) FROM items
         WHERE {}",
        metadata::OMDB_SCORABLE
    )))
    .fetch_one(&state.db)
    .await?;
    Ok(MetadataSettings {
        tmdb_api_key_set: settings.tmdb_key.is_some(),
        language: settings.language,
        tvdb_api_key_set: settings.tvdb_key.is_some(),
        tvdb_pin_set: settings.tvdb_pin.is_some(),
        omdb_api_key_set: settings.omdb_key.is_some(),
        omdb_total,
        omdb_scored,
        omdb_paused_until: state
            .metadata
            .omdb_paused_until()
            .map(|until| until.to_rfc3339_opts(chrono::SecondsFormat::Secs, true)),
        lastfm_api_key_set: metadata::setting(&state.db, crate::scrobble::lastfm::SETTING_KEY)
            .await?
            .is_some(),
        trakt_set: crate::tracking::keys(state, crate::tracking::Service::Trakt)
            .await?
            .is_some(),
        simkl_set: crate::tracking::keys(state, crate::tracking::Service::Simkl)
            .await?
            .is_some(),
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
    _: Admin,
) -> Result<Json<MetadataSettings>, ApiError> {
    Ok(Json(read(&state).await?))
}

/// Updates provider keys or the language. Setting a key starts matching pending movies and
/// fetches details again for everything matched.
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
    _: Admin,
    ApiJson(body): ApiJson<UpdateMetadataSettings>,
) -> Result<Json<MetadataSettings>, ApiError> {
    if let Some(language) = &body.language {
        let Some(language) = auth::validate_locale(language)? else {
            return Err(ApiError::BadRequest(
                "language must look like en or en-US".into(),
            ));
        };
        metadata::set_setting(&state.db, SETTING_LANGUAGE, Some(&language)).await?;
    }
    // Saved, it would look like the daily limit was reached.
    if let Some(key) = body.omdb_api_key.as_deref().map(str::trim)
        && !key.is_empty()
        && metadata::omdb::unknown_key(&state.metadata.http, key).await
    {
        return Err(ApiError::BadRequest(
            "OMDb doesn't know this key: check it, and that you opened the link in OMDb's email to turn it on".into(),
        ));
    }
    let keys = [
        (SETTING_TMDB_KEY, &body.tmdb_api_key),
        (SETTING_TVDB_KEY, &body.tvdb_api_key),
        (SETTING_TVDB_PIN, &body.tvdb_pin),
        (SETTING_OMDB_KEY, &body.omdb_api_key),
        (crate::scrobble::lastfm::SETTING_KEY, &body.lastfm_api_key),
        (
            crate::scrobble::lastfm::SETTING_SECRET,
            &body.lastfm_api_secret,
        ),
        (crate::tracking::trakt::SETTING_ID, &body.trakt_client_id),
        (
            crate::tracking::trakt::SETTING_SECRET,
            &body.trakt_client_secret,
        ),
        (crate::tracking::simkl::SETTING_ID, &body.simkl_client_id),
    ];
    let mut added = false;
    for (setting, value) in keys {
        let Some(value) = value else { continue };
        let value = value.trim();
        if value.len() > 1024 {
            return Err(ApiError::BadRequest(
                "keys must be at most 1024 characters".into(),
            ));
        }
        // shortcut: stored in plain text in the database (never returned by the API); see add-metadata design risks.
        metadata::set_setting(&state.db, setting, Some(value).filter(|v| !v.is_empty())).await?;
        // Last.fm's key is for scrobbling, not details.
        // Neither are Trakt's and Simkl's (watch histories).
        added |= !value.is_empty()
            && !["lastfm", "trakt", "simkl"]
                .iter()
                .any(|p| setting.starts_with(p));
    }
    if body
        .omdb_api_key
        .as_deref()
        .is_some_and(|k| !k.trim().is_empty())
    {
        // A new OMDb key: every title is asked again, starting now.
        sqlx::query("UPDATE items SET omdb_checked_at = NULL WHERE kind IN ('movie', 'show')")
            .execute(&state.db)
            .await?;
        state.metadata.resume_omdb();
    }
    if body
        .tmdb_api_key
        .as_deref()
        .is_some_and(|k| !k.trim().is_empty())
    {
        // Movies here that had a linked server's info for want of a key are matched now.
        crate::linked::release(&state, None).await?;
    }
    if added {
        // A new source can add details to everything matched so far.
        sqlx::query(
            "UPDATE items SET details_status = 'pending'
             WHERE kind IN ('movie', 'show') AND metadata_status = 'matched'",
        )
        .execute(&state.db)
        .await?;
        state.metadata.request();
    }
    Ok(Json(read(&state).await?))
}
