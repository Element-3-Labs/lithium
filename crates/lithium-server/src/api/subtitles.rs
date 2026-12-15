//! Subtitles of a media file (external files, OpenSubtitles search and download), and their settings.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::ai;
use crate::api::files::visible_file;
use crate::auth::Admin;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};
use crate::metadata::{set_setting, setting};
use crate::subtitles::opensubtitles::{self, Found};
use crate::subtitles::{self, SaveError};

/// A subtitle file outside the video.
#[derive(Debug, Serialize, ToSchema)]
pub struct SubtitleFile {
    /// Set for subtitles Lithium downloaded (they can be removed).
    pub id: Option<i64>,
    pub name: String,
    pub language: Option<String>,
    pub forced: bool,
    pub hearing_impaired: bool,
}

impl From<subtitles::External> for SubtitleFile {
    fn from(e: subtitles::External) -> Self {
        Self {
            id: e.downloaded,
            name: e
                .path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default(),
            language: e.language,
            forced: e.forced,
            hearing_impaired: e.hearing_impaired,
        }
    }
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct SearchQuery {
    /// ISO 639-2 code, e.g. `eng`, `fre`.
    pub language: String,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct DownloadSubtitle {
    /// From a search result.
    pub provider_file_id: String,
    pub language: String,
    #[serde(default)]
    pub release: String,
    #[serde(default)]
    pub forced: bool,
    #[serde(default)]
    pub hearing_impaired: bool,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct SubtitleSettings {
    pub api_key_set: bool,
    pub username: Option<String>,
    pub password_set: bool,
    /// Languages fetched automatically after an import (ISO 639-2).
    pub languages: Vec<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateSubtitleSettings {
    /// An empty string removes it.
    pub api_key: Option<String>,
    /// An empty string removes the account.
    pub username: Option<String>,
    pub password: Option<String>,
    pub languages: Option<Vec<String>>,
}

fn provider(e: opensubtitles::Error) -> ApiError {
    match e {
        opensubtitles::Error::NoKey | opensubtitles::Error::Refused => {
            ApiError::BadRequest(e.to_string())
        }
        opensubtitles::Error::Quota(_) => {
            ApiError::Rejected(StatusCode::TOO_MANY_REQUESTS, e.to_string())
        }
        opensubtitles::Error::Unreachable(_) => {
            ApiError::Rejected(StatusCode::BAD_GATEWAY, e.to_string())
        }
    }
}

async fn creds(state: &AppState) -> Result<opensubtitles::Credentials, ApiError> {
    opensubtitles::credentials(&state.db)
        .await?
        .ok_or_else(|| provider(opensubtitles::Error::NoKey))
}

pub async fn languages(db: &sqlx::SqlitePool) -> anyhow::Result<Vec<String>> {
    Ok(setting(db, opensubtitles::SETTING_LANGUAGES)
        .await?
        .and_then(|l| serde_json::from_str(&l).ok())
        .unwrap_or_default())
}

/// Subtitle files outside the video: next to it, then downloaded ones.
#[utoipa::path(operation_id = "list_subtitles", get, path = "/files/{id}/subtitles", tag = "playback",
    params(("id" = i64, Path, description = "Media file id")),
    responses((status = 200, body = Vec<SubtitleFile>), (status = 404, body = crate::error::Problem)))]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Vec<SubtitleFile>>, ApiError> {
    let file = visible_file(&state, &current, id).await?;
    let external = subtitles::external(
        &state.db,
        &crate::share::Blocking::new(&state.shares),
        id,
        &file.path,
    )
    .await?;
    Ok(Json(external.into_iter().map(Into::into).collect()))
}

/// Searches OpenSubtitles for this file in a language: exact (same file) matches first.
#[utoipa::path(operation_id = "search_subtitles", get, path = "/files/{id}/subtitles/search", tag = "playback",
    params(("id" = i64, Path, description = "Media file id"), SearchQuery),
    responses(
        (status = 200, body = Vec<Found>),
        (status = 400, description = "No API key, or OpenSubtitles refused it", body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
        (status = 502, body = crate::error::Problem),
    ))]
pub async fn search(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiQuery(query): ApiQuery<SearchQuery>,
) -> Result<Json<Vec<Found>>, ApiError> {
    let file = visible_file(&state, &current, id).await?;
    let creds = creds(&state).await?;
    let language = subtitles::language(&query.language)
        .ok_or_else(|| ApiError::BadRequest("unknown language".into()))?;
    let what = subtitles::query_for(
        &state.db,
        &crate::share::Blocking::new(&state.shares),
        id,
        &file.path,
    )
    .await?;
    let found = opensubtitles::search(&state.metadata.http, &creds, &what, language)
        .await
        .map_err(provider)?;
    Ok(Json(found))
}

/// Downloads a search result for this file. It's stored on the server, never next to the media.
#[utoipa::path(operation_id = "download_subtitle", post, path = "/files/{id}/subtitles", tag = "playback",
    params(("id" = i64, Path, description = "Media file id")), request_body = DownloadSubtitle,
    responses(
        (status = 201, body = SubtitleFile),
        (status = 400, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
        (status = 429, description = "Download quota used up", body = crate::error::Problem),
    ))]
pub async fn download(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<DownloadSubtitle>,
) -> Result<(StatusCode, Json<SubtitleFile>), ApiError> {
    visible_file(&state, &current, id).await?;
    let creds = creds(&state).await?;
    let found = Found {
        provider_file_id: body.provider_file_id,
        language: body.language,
        release: body.release,
        hearing_impaired: body.hearing_impaired,
        forced: body.forced,
        downloads: 0,
        exact: false,
    };
    let saved = subtitles::save(
        &state.db,
        &state.data_dir,
        &state.metadata.http,
        &creds,
        id,
        &found,
    )
    .await
    .map_err(|e| match e {
        SaveError::Provider(e) => provider(e),
        SaveError::Other(e) => ApiError::Internal(e),
    })?;
    let file = visible_file(&state, &current, id).await?;
    let entry = subtitles::external(
        &state.db,
        &crate::share::Blocking::new(&state.shares),
        id,
        &file.path,
    )
    .await?
    .into_iter()
    .find(|e| e.downloaded == Some(saved))
    .ok_or(ApiError::NotFound)?;
    Ok((StatusCode::CREATED, Json(entry.into())))
}

/// Removes a subtitle Lithium downloaded. Files next to the media can't be removed here.
#[utoipa::path(operation_id = "remove_subtitle", delete, path = "/files/{id}/subtitles/{subtitle}", tag = "playback",
    params(("id" = i64, Path, description = "Media file id"), ("subtitle" = i64, Path, description = "Downloaded subtitle id")),
    responses((status = 204, description = "Removed"), (status = 404, body = crate::error::Problem)))]
pub async fn remove(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath((id, subtitle)): ApiPath<(i64, i64)>,
) -> Result<StatusCode, ApiError> {
    visible_file(&state, &current, id).await?;
    let path: String =
        sqlx::query_scalar("DELETE FROM subtitles WHERE id = ? AND file_id = ? RETURNING path")
            .bind(subtitle)
            .bind(id)
            .fetch_optional(&state.db)
            .await?
            .ok_or(ApiError::NotFound)?;
    crate::subtitles::timing::clear(&state.db, id, &format!("d{subtitle}")).await?;
    // Only files under the data folder: these are Lithium's own.
    if std::path::Path::new(&path).starts_with(state.data_dir.join("subtitles")) {
        let _ = tokio::fs::remove_file(&path).await;
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct TranslateSubtitle {
    /// The language to translate into (ISO 639-2, e.g. `fre`; `fr` or `french` work too).
    pub language: String,
}

/// Translates a playing track's subtitles with the person's assistant model, cue by cue, the
/// timings kept. The translation is stored on the server like a downloaded subtitle; the
/// session's tracks then list it once playback reloads them.
#[utoipa::path(operation_id = "translate_subtitle", post, path = "/playback/{session}/subtitles/{name}/translate", tag = "playback",
    params(("session" = String, Path, description = "Session id"), ("name" = String, Path, description = "The track (`<stream index>` or `x<n>`)")),
    request_body = TranslateSubtitle,
    responses(
        (status = 201, body = SubtitleFile),
        (status = 400, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
        (status = 502, description = "The model didn't translate it", body = crate::error::Problem),
    ))]
pub async fn translate(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath((session, name)): ApiPath<(String, String)>,
    ApiJson(body): ApiJson<TranslateSubtitle>,
) -> Result<(StatusCode, Json<SubtitleFile>), ApiError> {
    use crate::subtitles::translate;
    let session = state
        .transcoder
        .get(&session)
        .filter(|s| s.user_id == current.user.id && s.file_id > 0)
        .ok_or(ApiError::NotFound)?;
    let language = subtitles::language(&body.language)
        .ok_or_else(|| ApiError::BadRequest("unknown language".into()))?;
    let (_, whole) = crate::api::stream::subtitle_track(&state, &session, &name).await?;
    let cues = translate::parse(&whole);
    if cues.is_empty() {
        return Err(ApiError::BadRequest(
            "This track has no text to translate.".into(),
        ));
    }
    if cues.len() > 5000 {
        return Err(ApiError::BadRequest(
            "This track is too long to translate.".into(),
        ));
    }
    let (model_id, model) = crate::api::assistant::model_for(&state, &current).await?;
    let job = format!("translate-{}-{name}-{language}", session.file_id);
    let total = cues.len() as i64;
    state.jobs.start(
        &job,
        &format!("Translating subtitles ({language})"),
        total,
        &[],
    );
    let mut used = ai::Usage::default();
    let done = translate::translate(
        &state.metadata.http.client,
        &model,
        &cues,
        language,
        |n, usage| {
            used.input += usage.input;
            used.output += usage.output;
            state.jobs.step(&job, None, total - n as i64);
        },
    )
    .await;
    ai::record(&state.db, model_id, used).await?;
    let translated = match done {
        Ok(cues) => {
            state.jobs.finish(&job, "translated");
            cues
        }
        Err(e) => {
            state.jobs.finish(&job, "failed");
            return Err(crate::api::assistant::model_failed(e));
        }
    };
    let dir = state
        .data_dir
        .join("subtitles")
        .join(session.file_id.to_string());
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(anyhow::Error::from)?;
    let path = dir.join(format!("{}.{language}.vtt", uuid::Uuid::new_v4().simple()));
    tokio::fs::write(&path, translate::write(&translated))
        .await
        .map_err(anyhow::Error::from)?;
    let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO subtitles (file_id, language, provider, release, path, added_at)
         VALUES (?, ?, 'ai', 'Translated', ?, {}) RETURNING id",
        crate::auth::NOW
    )))
    .bind(session.file_id)
    .bind(language)
    .bind(path.to_string_lossy())
    .fetch_one(&state.db)
    .await?;
    let file = visible_file(&state, &current, session.file_id).await?;
    let entry = subtitles::external(
        &state.db,
        &crate::share::Blocking::new(&state.shares),
        session.file_id,
        &file.path,
    )
    .await?
    .into_iter()
    .find(|e| e.downloaded == Some(id))
    .ok_or(ApiError::NotFound)?;
    Ok((StatusCode::CREATED, Json(entry.into())))
}

async fn read_settings(state: &AppState) -> Result<SubtitleSettings, ApiError> {
    Ok(SubtitleSettings {
        api_key_set: setting(&state.db, opensubtitles::SETTING_KEY)
            .await?
            .is_some(),
        username: setting(&state.db, opensubtitles::SETTING_USERNAME).await?,
        password_set: setting(&state.db, opensubtitles::SETTING_PASSWORD)
            .await?
            .is_some(),
        languages: languages(&state.db).await?,
    })
}

/// OpenSubtitles account and automatic languages (admins). Keys and passwords are never returned.
#[utoipa::path(operation_id = "get_subtitle_settings", get, path = "/settings/subtitles", tag = "settings",
    responses((status = 200, body = SubtitleSettings), (status = 403, body = crate::error::Problem)))]
pub async fn get_settings(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<SubtitleSettings>, ApiError> {
    Ok(Json(read_settings(&state).await?))
}

#[utoipa::path(operation_id = "update_subtitle_settings", put, path = "/settings/subtitles", tag = "settings", request_body = UpdateSubtitleSettings,
    responses((status = 200, body = SubtitleSettings), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn update_settings(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<UpdateSubtitleSettings>,
) -> Result<Json<SubtitleSettings>, ApiError> {
    let languages = match &body.languages {
        Some(codes) => {
            let mut normalized = Vec::new();
            for code in codes {
                let code = subtitles::language(code)
                    .ok_or_else(|| ApiError::BadRequest(format!("unknown language {code}")))?;
                if !normalized.iter().any(|c| c == code) {
                    normalized.push(code.to_owned());
                }
            }
            Some(normalized)
        }
        None => None,
    };
    for (key, value) in [
        (
            opensubtitles::SETTING_KEY,
            body.api_key.as_deref().map(str::trim),
        ),
        (
            opensubtitles::SETTING_USERNAME,
            body.username.as_deref().map(str::trim),
        ),
        (opensubtitles::SETTING_PASSWORD, body.password.as_deref()),
    ] {
        if let Some(value) = value {
            set_setting(&state.db, key, (!value.is_empty()).then_some(value)).await?;
        }
    }
    if body
        .username
        .as_deref()
        .is_some_and(|u| u.trim().is_empty())
    {
        set_setting(&state.db, opensubtitles::SETTING_PASSWORD, None).await?;
    }
    if body.username.is_some() || body.password.is_some() {
        opensubtitles::forget_token();
    }
    if let Some(languages) = languages {
        let json = serde_json::to_string(&languages).map_err(anyhow::Error::from)?;
        set_setting(&state.db, opensubtitles::SETTING_LANGUAGES, Some(&json)).await?;
    }
    Ok(Json(read_settings(&state).await?))
}
