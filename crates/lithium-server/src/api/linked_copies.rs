//! Downloading from a linked server ([`crate::linked::copy`]). Sharing side: the files a linked
//! server is let download (`/federation/files`). Linking side, for admins: what a title lacks here,
//! starting its download, and following those that run.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use axum::Json;
use axum::extract::{Request, State};
use axum::http::StatusCode;
use axum::response::Response;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::acquire::import::{COVER_EXTENSIONS, COVER_NAMES};
use crate::api::items::visible_item;
use crate::api::linked::link_account;
use crate::auth::{Admin, CurrentUser};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::library::{ItemKind, parse, visible_library};
use crate::linked::copy::{self, BesideFile, SharedFile};
use crate::share::{Blocking, Meta};

/// File `id` with what is beside it, when the linked server asking may download it: the media file
/// first.
async fn given(
    state: &AppState,
    current: &CurrentUser,
    id: i64,
) -> Result<Vec<(PathBuf, i64)>, ApiError> {
    link_account(state, current).await?;
    let allowed: bool = sqlx::query_scalar("SELECT can_copy FROM server_links WHERE user_id = ?")
        .bind(current.user.id)
        .fetch_one(&state.db)
        .await?;
    if !allowed {
        return Err(ApiError::Rejected(
            StatusCode::FORBIDDEN,
            "this server doesn't let yours download its files".into(),
        ));
    }
    let (path, size, kind): (String, i64, ItemKind) = sqlx::query_as(
        "SELECT f.path, f.size, i.kind FROM media_files f JOIN items i ON i.id = f.item_id
         JOIN libraries l ON l.id = f.library_id AND l.source = 'folders'
         JOIN library_access a ON a.library_id = f.library_id AND a.user_id = ? WHERE f.id = ?",
    )
    .bind(current.user.id)
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)?;
    let media = PathBuf::from(path);
    let fs = Blocking::new(&state.shares);
    let beside = {
        let media = media.clone();
        tokio::task::spawn_blocking(move || beside(&fs, &media, kind == ItemKind::Track))
            .await
            .map_err(anyhow::Error::from)?
    };
    let mut files = vec![(media, size)];
    files.extend(
        beside
            .into_iter()
            .map(|(path, meta)| (path, meta.size as i64)),
    );
    Ok(files)
}

/// The subtitles of a video; a song's lyrics and its album's covers. By name, so a number means the
/// same file from one call to the next.
fn beside(fs: &Blocking, media: &Path, song: bool) -> Vec<(PathBuf, Meta)> {
    let dir = media.parent().unwrap_or(Path::new("/"));
    let mut files = fs.list(dir).unwrap_or_default();
    let subtitles: HashSet<PathBuf> = if song {
        HashSet::new()
    } else {
        crate::subtitles::sidecars(fs, media)
            .into_iter()
            .map(|s| s.path)
            .collect()
    };
    let stem = parse::stem(media).to_lowercase();
    files.retain(|(name, _)| {
        let lower = name.to_lowercase();
        let Some((head, extension)) = lower.rsplit_once('.') else {
            return false;
        };
        if song {
            (extension == "lrc" && head == stem)
                || (COVER_NAMES.contains(&head) && COVER_EXTENSIONS.contains(&extension))
        } else {
            subtitles.contains(&dir.join(name))
        }
    });
    files.sort_by(|a, b| a.0.cmp(&b.0));
    files
        .into_iter()
        .filter_map(|(name, meta)| Some((dir.join(name), meta.ok()?)))
        .collect()
}

/// A shared file, for a linked server that may download it: its name, and the files beside it.
#[utoipa::path(operation_id = "federation_file", get, path = "/federation/files/{id}", tag = "auth",
    params(("id" = i64, Path, description = "File id")),
    responses((status = 200, body = SharedFile), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn shared_file(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<SharedFile>, ApiError> {
    let mut files = given(&state, &current, id)
        .await?
        .into_iter()
        .map(|(path, size)| {
            let name = path.file_name().unwrap_or_default().to_string_lossy();
            (name.into_owned(), size)
        });
    let (name, size) = files.next().ok_or(ApiError::NotFound)?;
    crate::linked::note(&state, current.user.id, id, true).await?;
    Ok(Json(SharedFile {
        name,
        size,
        beside: files
            .map(|(name, size)| BesideFile { name, size })
            .collect(),
    }))
}

/// The bytes of a shared file (`n` = 0) or of a file beside it (from 1, in the order listed), with
/// byte ranges.
#[utoipa::path(operation_id = "federation_file_bytes", get, path = "/federation/files/{id}/{n}", tag = "auth",
    params(("id" = i64, Path, description = "File id"), ("n" = usize, Path, description = "0 for the file, or the place of a file beside it")),
    responses((status = 200, description = "The file", content_type = "application/octet-stream"),
        (status = 206, description = "The range asked"), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn shared_file_bytes(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath((id, n)): ApiPath<(i64, usize)>,
    request: Request,
) -> Result<Response, ApiError> {
    let files = given(&state, &current, id).await?;
    let (path, _) = files.get(n).ok_or(ApiError::NotFound)?;
    crate::api::stream::serve_original(&state, path, request).await
}

/// A download from linked servers.
#[derive(Debug, Serialize, ToSchema)]
pub struct LinkedCopy {
    pub id: i64,
    /// The title's name, as when it was asked.
    pub title: String,
    /// The title, while it is in the library.
    pub item_id: Option<i64>,
    pub kind: Option<ItemKind>,
    pub library_id: i64,
    /// The library's name.
    pub library: String,
    /// The servers it comes from.
    pub servers: Vec<String>,
    pub state: CopyState,
    /// Why it failed or waits.
    pub error: Option<String>,
    pub files: i64,
    /// Files in the library already.
    pub files_done: i64,
    pub size: i64,
    pub received: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(rename_all = "snake_case")]
pub enum CopyState {
    Queued,
    Running,
    /// Its server can't be reached: it goes on once it answers.
    Waiting,
    Paused,
    Failed,
    Done,
}

#[derive(sqlx::FromRow)]
struct Row {
    id: i64,
    title: String,
    item_id: Option<i64>,
    kind: Option<ItemKind>,
    library_id: i64,
    library: String,
    servers: sqlx::types::Json<Vec<String>>,
    state: CopyState,
    error: Option<String>,
    files: i64,
    files_done: i64,
    size: i64,
    received: i64,
    created_at: String,
}

/// The downloads `filter` keeps (over `c`, its `?1` bound to `value`), the newest first.
async fn read(state: &AppState, filter: &str, value: i64) -> Result<Vec<LinkedCopy>, ApiError> {
    let rows: Vec<Row> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT c.id, c.title, c.item_id, i.kind, c.library_id, l.name AS library, c.state, c.error, c.created_at,
                count(f.id) AS files, count(f.path) AS files_done, coalesce(sum(f.size), 0) AS size,
                coalesce(sum(f.received), 0) AS received, json_group_array(DISTINCT f.server_name) AS servers
         FROM linked_copies c JOIN libraries l ON l.id = c.library_id JOIN linked_copy_files f ON f.copy_id = c.id
         LEFT JOIN items i ON i.id = c.item_id
         WHERE {filter} GROUP BY c.id ORDER BY c.id DESC"
    )))
    .bind(value)
    .fetch_all(&state.db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| LinkedCopy {
            id: r.id,
            title: r.title,
            item_id: r.item_id,
            kind: r.kind,
            library_id: r.library_id,
            library: r.library,
            servers: r.servers.0,
            state: r.state,
            error: r.error,
            files: r.files,
            files_done: r.files_done,
            size: r.size,
            received: r.received,
            created_at: r.created_at,
        })
        .collect())
}

async fn one(state: &AppState, id: i64) -> Result<LinkedCopy, ApiError> {
    read(state, "c.id = ?1 AND c.hidden = 0", id)
        .await?
        .pop()
        .ok_or(ApiError::NotFound)
}

/// What a title lacks here and linked servers let this one download.
#[derive(Debug, Serialize, ToSchema)]
pub struct CopyPlan {
    /// Files to download; 0 when nothing is missing, or all of it is on its way.
    pub files: i64,
    pub size: i64,
    /// The servers they come from.
    pub servers: Vec<String>,
    /// The libraries they can go in: the one that shows the title first, when it has a folder.
    /// Empty: a library of that kind with a folder is needed first.
    pub libraries: Vec<CopyTarget>,
    /// The unfinished download it is part of, if any.
    pub current: Option<LinkedCopy>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct CopyTarget {
    pub id: i64,
    pub name: String,
    /// Where the files go, below the library's folder.
    pub folder: String,
}

/// The libraries with a folder that take what's in `library`, itself first.
async fn targets(state: &AppState, library: i64) -> Result<Vec<(i64, String)>, ApiError> {
    Ok(sqlx::query_as(
        "SELECT l.id, l.name FROM libraries l WHERE l.source = 'folders'
           AND l.kind = (SELECT kind FROM libraries WHERE id = ?1)
           AND EXISTS (SELECT 1 FROM library_folders f WHERE f.library_id = l.id)
         ORDER BY l.id = ?1 DESC, l.name COLLATE NOCASE, l.id",
    )
    .bind(library)
    .fetch_all(&state.db)
    .await?)
}

/// What can be downloaded of a title from linked servers: its size, where it goes, and how far a
/// running download is.
#[utoipa::path(operation_id = "get_item_copy", get, path = "/items/{id}/copy", tag = "downloads",
    params(("id" = i64, Path, description = "Item id")),
    responses((status = 200, body = CopyPlan), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn plan(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<CopyPlan>, ApiError> {
    let item = visible_item(&state, &current, id).await?;
    let files = copy::missing(&state, id).await?;
    let mut servers: Vec<String> = Vec::new();
    for file in &files {
        if !servers.contains(&file.server_name) {
            servers.push(file.server_name.clone());
        }
    }
    let mut libraries = Vec::new();
    if let (Some(first), Some(last)) = (files.first(), files.last()) {
        for (library, name) in targets(&state, item.library_id).await? {
            let folder = copy::planned_folder(&state, library, first.item_id).await?;
            let end = copy::planned_folder(&state, library, last.item_id).await?;
            libraries.push(CopyTarget {
                id: library,
                name,
                folder: common(&folder, &end),
            });
        }
    }
    let current = read(
        &state,
        "c.state != 'done' AND c.id IN (
            WITH RECURSIVE tree(id) AS (
                SELECT ?1 UNION ALL SELECT i.id FROM items i JOIN tree t ON i.parent_id = t.id)
            SELECT copy_id FROM linked_copy_files WHERE item_id IN (SELECT id FROM tree))",
        id,
    )
    .await?
    .pop();
    Ok(Json(CopyPlan {
        files: files.len() as i64,
        size: files.iter().map(|f| f.size).sum(),
        servers,
        libraries,
        current,
    }))
}

/// The folders two paths share.
fn common(a: &str, b: &str) -> String {
    let shared: PathBuf = Path::new(a)
        .components()
        .zip(Path::new(b).components())
        .take_while(|(a, b)| a == b)
        .map(|(a, _)| a)
        .collect();
    shared.to_string_lossy().into_owned()
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct StartCopy {
    /// The library it goes in (`CopyPlan::libraries`); the first one when absent.
    pub library_id: Option<i64>,
}

/// Downloads what a title lacks here from the linked servers that have it, named and filed as an
/// import is.
#[utoipa::path(operation_id = "copy_item", post, path = "/items/{id}/copy", tag = "downloads",
    params(("id" = i64, Path, description = "Item id")), request_body = StartCopy,
    responses((status = 200, body = LinkedCopy), (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem), (status = 409, body = crate::error::Problem)))]
pub async fn start(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<StartCopy>,
) -> Result<Json<LinkedCopy>, ApiError> {
    let item = visible_item(&state, &current, id).await?;
    let libraries = targets(&state, item.library_id).await?;
    let library = match body.library_id {
        Some(wanted) => libraries.iter().find(|(l, _)| *l == wanted),
        None => libraries.first(),
    }
    .map(|(l, _)| *l)
    .ok_or_else(|| ApiError::BadRequest("choose a library of that kind with a folder".into()))?;
    visible_library(&state, &current, library).await?;
    let files = copy::missing(&state, id).await?;
    if files.is_empty() {
        return Err(ApiError::Conflict(
            "nothing is left to download: it is here, or on its way".into(),
        ));
    }
    let copy = copy::start(&state, id, &item.title, library, &files).await?;
    Ok(Json(one(&state, copy).await?))
}

/// The downloads from linked servers, the newest first.
#[utoipa::path(operation_id = "list_linked_copies", get, path = "/linked-copies", tag = "downloads",
    responses((status = 200, body = Vec<LinkedCopy>), (status = 403, body = crate::error::Problem)))]
pub async fn list(
    State(state): State<AppState>,
    _: Admin,
) -> Result<Json<Vec<LinkedCopy>>, ApiError> {
    Ok(Json(read(&state, "c.hidden = ?1", 0).await?))
}

/// Pauses a download from a linked server; what came stays.
#[utoipa::path(operation_id = "pause_linked_copy", post, path = "/linked-copies/{id}/pause", tag = "downloads",
    params(("id" = i64, Path, description = "Download id")),
    responses((status = 200, body = LinkedCopy), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn pause(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<LinkedCopy>, ApiError> {
    sqlx::query(
        "UPDATE linked_copies SET state = 'paused', error = NULL WHERE id = ? AND state IN ('queued', 'running', 'waiting')",
    )
    .bind(id)
    .execute(&state.db)
    .await?;
    copy::changed(&state, id);
    Ok(Json(one(&state, id).await?))
}

/// Goes on with a paused, waiting or failed download from a linked server.
#[utoipa::path(operation_id = "resume_linked_copy", post, path = "/linked-copies/{id}/resume", tag = "downloads",
    params(("id" = i64, Path, description = "Download id")),
    responses((status = 200, body = LinkedCopy), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn resume(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<LinkedCopy>, ApiError> {
    sqlx::query(
        "UPDATE linked_copies SET state = 'queued', error = NULL WHERE id = ? AND state IN ('paused', 'waiting', 'failed')",
    )
    .bind(id)
    .execute(&state.db)
    .await?;
    copy::changed(&state, id);
    copy::kick(&state);
    Ok(Json(one(&state, id).await?))
}

/// Cancels a download from a linked server, or takes a finished one off the list. Files already in
/// the library stay.
#[utoipa::path(operation_id = "remove_linked_copy", delete, path = "/linked-copies/{id}", tag = "downloads",
    params(("id" = i64, Path, description = "Download id")),
    responses((status = 204, description = "Removed"), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn remove(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    one(&state, id).await?;
    copy::remove(&state, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_titles_folder_is_what_its_files_share() {
        let common = super::common;
        assert_eq!(common("Air/Moon (1998)", "Air/Talkie (2001)"), "Air");
        assert_eq!(common("Heat (1995)", "Heat (1995)"), "Heat (1995)");
        assert_eq!(common("A", "B"), "");
    }
}
