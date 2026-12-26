//! "Import media": an admin uploads files into a library, then says what they are (see
//! `library::upload`).

use axum::Json;
use axum::body::{Body, Bytes};
use axum::extract::State;
use axum::extract::rejection::BytesRejection;
use axum::http::StatusCode;
use serde::Deserialize;
use utoipa::{IntoParams, ToSchema};

use super::AppState;
use crate::auth::Admin;
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};
use crate::library::upload::{self, FinishImport, MediaImport, UploadFile};

#[derive(Debug, Deserialize, ToSchema)]
pub struct NewImport {
    pub library_id: i64,
    /// One movie or video, a show's episodes, or an album's tracks, with the subtitles, lyrics and
    /// covers that go with them.
    pub files: Vec<UploadFile>,
}

/// Starts an import: its files are then uploaded one by one, and it is finished by saying what
/// they are (admins).
#[utoipa::path(operation_id = "create_import", post, path = "/imports", tag = "libraries", request_body = NewImport,
    responses((status = 201, body = MediaImport), (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem),
        (status = 507, description = "Not enough free space", body = crate::error::Problem)))]
pub async fn create(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<NewImport>,
) -> Result<(StatusCode, Json<MediaImport>), ApiError> {
    let import = upload::create(&state, body.library_id, body.files).await?;
    Ok((StatusCode::CREATED, Json(import)))
}

/// The imports not in a library yet (admins).
#[utoipa::path(operation_id = "list_imports", get, path = "/imports", tag = "libraries",
    responses((status = 200, body = Vec<MediaImport>), (status = 403, body = crate::error::Problem)))]
pub async fn list(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<Vec<MediaImport>>, ApiError> {
    Ok(Json(upload::list(&state).await?))
}

/// How far an import is (admins).
#[utoipa::path(operation_id = "get_import", get, path = "/imports/{id}", tag = "libraries",
    params(("id" = String, Path, description = "Import id")),
    responses((status = 200, body = MediaImport), (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem)))]
pub async fn get(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<String>,
) -> Result<Json<MediaImport>, ApiError> {
    Ok(Json(upload::get(&state, &id).await?))
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ChunkQuery {
    /// Where this piece starts: the bytes received so far.
    pub offset: u64,
}

/// Uploads the next piece of a file, streamed to disk (admins). A piece of any size: small ones
/// lose less when the connection is cut.
#[utoipa::path(operation_id = "upload_import_file", put, path = "/imports/{id}/files/{n}", tag = "libraries",
    params(("id" = String, Path, description = "Import id"), ("n" = usize, Path, description = "The file's place in the import's list, from 0"), ChunkQuery),
    request_body(content = Vec<u8>, content_type = "application/octet-stream"),
    responses((status = 204, description = "Received"), (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem),
        (status = 409, description = "Not where the file is: ask the import how much was received", body = crate::error::Problem)))]
pub async fn upload_file(
    State(state): State<AppState>,
    _: Admin,
    ApiPath((id, n)): ApiPath<(String, usize)>,
    ApiQuery(query): ApiQuery<ChunkQuery>,
    body: Body,
) -> Result<StatusCode, ApiError> {
    upload::receive(&state, &id, n, query.offset, body).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Sets the poster (an album's cover) of what is being imported, kept next to the media (admins).
#[utoipa::path(operation_id = "upload_import_poster", put, path = "/imports/{id}/poster", tag = "libraries",
    params(("id" = String, Path, description = "Import id")),
    request_body(content = Vec<u8>, content_type = "image/*", description = "JPEG, PNG or WebP"),
    responses((status = 204, description = "Received"), (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem),
        (status = 413, description = "Larger than 10 MB", body = crate::error::Problem)))]
pub async fn upload_poster(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<String>,
    body: Result<Bytes, BytesRejection>,
) -> Result<StatusCode, ApiError> {
    let body = body.map_err(|e| ApiError::Rejected(e.status(), e.body_text()))?;
    upload::set_poster(&state, &id, body.to_vec()).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Says what the uploaded files are, and puts them in the library in the background (admins).
#[utoipa::path(operation_id = "finish_import", post, path = "/imports/{id}/finish", tag = "libraries",
    params(("id" = String, Path, description = "Import id")), request_body = FinishImport,
    responses((status = 202, description = "Being added; the import's `state` says when it's done"),
        (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
        (status = 409, description = "The library has a title of that name", body = crate::error::Problem),
        (status = 502, description = "The provider can't be reached", body = crate::error::Problem)))]
pub async fn finish(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<String>,
    ApiJson(body): ApiJson<FinishImport>,
) -> Result<StatusCode, ApiError> {
    upload::finish(&state, &id, body).await?;
    Ok(StatusCode::ACCEPTED)
}

/// Cancels an import and deletes what was uploaded (admins).
#[utoipa::path(operation_id = "cancel_import", delete, path = "/imports/{id}", tag = "libraries",
    params(("id" = String, Path, description = "Import id")),
    responses((status = 204), (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
        (status = 409, description = "It is being added to the library", body = crate::error::Problem)))]
pub async fn cancel(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<String>,
) -> Result<StatusCode, ApiError> {
    upload::cancel(&state, &id).await?;
    Ok(StatusCode::NO_CONTENT)
}
