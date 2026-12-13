//! A title's trailer, prepared as an MP4 for players without YouTube (`crate::trailers`).

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::{Request, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde::Serialize;
use tower::ServiceExt;
use tower_http::services::ServeFile;
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiPath};
use crate::library::ItemKind;

/// How long a prepared trailer's address works.
const LINK_LIFE: Duration = Duration::from_secs(24 * 3600);

/// Addresses handed out: token → (file, when it stops working).
static LINKS: LazyLock<Mutex<HashMap<String, (PathBuf, Instant)>>> = LazyLock::new(Mutex::default);

/// A movie's or show's trailer.
#[derive(Debug, Serialize, ToSchema)]
pub struct Trailer {
    /// A trailer file sits next to the media.
    pub local: bool,
    /// The YouTube key of the trailer TMDB lists; null when none.
    pub youtube: Option<String>,
}

/// `item`'s trailer, when it's a movie or show that has one.
pub(crate) async fn of(
    state: &AppState,
    id: i64,
    kind: ItemKind,
) -> Result<Option<Trailer>, ApiError> {
    if !matches!(kind, ItemKind::Movie | ItemKind::Show) {
        return Ok(None);
    }
    let local = crate::trailers::local(&state.db, id).await?.is_some();
    let youtube: Option<String> = sqlx::query_scalar("SELECT trailer_key FROM items WHERE id = ?")
        .bind(id)
        .fetch_one(&state.db)
        .await?;
    Ok((local || youtube.is_some()).then_some(Trailer { local, youtube }))
}

/// Where a prepared trailer plays.
#[derive(Debug, Serialize, ToSchema)]
pub struct PreparedTrailer {
    /// Address of the MP4 (byte ranges), relative to the server; works for a day without signing in.
    pub url: String,
}

/// Prepares a movie's or show's trailer as an MP4 (a local trailer file, else TMDB's YouTube
/// trailer fetched by the server) and answers once it's ready.
#[utoipa::path(
    post,
    path = "/items/{id}/trailer",
    tag = "items",
    params(("id" = i64, Path, description = "Item id")),
    responses(
        (status = 200, body = PreparedTrailer),
        (status = 404, description = "No such title, or it has no trailer", body = crate::error::Problem),
        (status = 502, description = "The trailer couldn't be fetched or converted", body = crate::error::Problem),
    )
)]
pub async fn prepare(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<PreparedTrailer>, ApiError> {
    let item = super::items::visible_item(&state, &current, id).await?;
    if of(&state, id, item.kind).await?.is_none() {
        return Err(ApiError::NotFound);
    }
    let path = crate::trailers::prepare(&state, id).await.map_err(|e| {
        tracing::warn!(item = id, error = format!("{e:#}"), "trailer unavailable");
        ApiError::Rejected(
            StatusCode::BAD_GATEWAY,
            "This trailer can’t play here.".into(),
        )
    })?;
    let token = uuid::Uuid::new_v4().simple().to_string();
    let mut links = LINKS.lock().expect("links lock");
    let now = Instant::now();
    links.retain(|_, (_, until)| *until > now);
    links.insert(token.clone(), (path, now + LINK_LIFE));
    Ok(Json(PreparedTrailer {
        url: format!("/api/v1/trailers/{token}.mp4"),
    }))
}

/// A prepared trailer, with byte ranges.
#[utoipa::path(
    get,
    path = "/trailers/{file}",
    tag = "items",
    security(()),
    params(("file" = String, Path, description = "`<token>.mp4`, as `POST /items/{id}/trailer` gave it (authorizes the request)")),
    responses((status = 200, description = "The trailer (video/mp4)"), (status = 404, body = crate::error::Problem))
)]
pub async fn file(ApiPath(file): ApiPath<String>, request: Request) -> Result<Response, ApiError> {
    let token = file.strip_suffix(".mp4").ok_or(ApiError::NotFound)?;
    let path = {
        let links = LINKS.lock().expect("links lock");
        links
            .get(token)
            .filter(|(_, until)| *until > Instant::now())
            .map(|(path, _)| path.clone())
    };
    let path = path.filter(|p| p.is_file()).ok_or(ApiError::NotFound)?;
    match ServeFile::new(path).oneshot(request).await {
        Ok(response) => Ok(response.into_response()),
        Err(never) => match never {},
    }
}
