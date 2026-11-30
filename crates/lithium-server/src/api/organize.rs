//! Organizing a library's files into its naming: preview, apply, undo (admins).

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::Serialize;
use sqlx::types::Json as DbJson;
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiPath};
use crate::library::organize::{self, Entry, EntryKind, EntryStatus};

/// One file of a run, with paths inside its library folder.
#[derive(Debug, Serialize, ToSchema)]
pub struct OrganizeEntry {
    pub kind: EntryKind,
    pub from: String,
    pub to: String,
    pub status: EntryStatus,
    pub reason: Option<String>,
    /// The movie or show it belongs to.
    pub group: String,
}

#[derive(Debug, Default, Serialize, ToSchema)]
pub struct OrganizeCounts {
    pub moves: usize,
    pub in_place: usize,
    pub skipped: usize,
    pub done: usize,
    pub failed: usize,
}

/// A preview of moves, or a run being applied or done.
#[derive(Debug, Serialize, ToSchema)]
pub struct OrganizeRun {
    pub id: i64,
    pub library_id: i64,
    /// planned, applying, done or failed.
    pub state: String,
    /// Set when this run undoes another.
    pub undo_of: Option<i64>,
    pub created_at: String,
    pub applied_at: Option<String>,
    pub error: Option<String>,
    pub counts: OrganizeCounts,
    /// Empty in lists.
    pub entries: Vec<OrganizeEntry>,
}

#[derive(sqlx::FromRow)]
struct RunRow {
    id: i64,
    library_id: i64,
    state: String,
    undo_of: Option<i64>,
    entries: DbJson<Vec<Entry>>,
    error: Option<String>,
    created_at: String,
    applied_at: Option<String>,
}

fn relative(path: &str, root: &str) -> String {
    std::path::Path::new(path)
        .strip_prefix(root)
        .map_or_else(|_| path.to_owned(), |p| p.to_string_lossy().into_owned())
}

fn view(row: RunRow, with_entries: bool) -> OrganizeRun {
    let mut counts = OrganizeCounts::default();
    for e in &row.entries.0 {
        match e.status {
            EntryStatus::Move => counts.moves += 1,
            EntryStatus::InPlace => counts.in_place += 1,
            EntryStatus::Skipped => counts.skipped += 1,
            EntryStatus::Done => counts.done += 1,
            EntryStatus::Failed => counts.failed += 1,
        }
    }
    let entries = if with_entries {
        row.entries
            .0
            .into_iter()
            .map(|e| OrganizeEntry {
                kind: e.kind,
                from: relative(&e.from, &e.root),
                to: relative(&e.to, &e.root),
                status: e.status,
                reason: e.reason,
                group: e.group,
            })
            .collect()
    } else {
        Vec::new()
    };
    OrganizeRun {
        id: row.id,
        library_id: row.library_id,
        state: row.state,
        undo_of: row.undo_of,
        created_at: row.created_at,
        applied_at: row.applied_at,
        error: row.error,
        counts,
        entries,
    }
}

const COLUMNS: &str = "id, library_id, state, undo_of, entries, error, created_at, applied_at";

async fn find(state: &AppState, id: i64) -> Result<RunRow, ApiError> {
    sqlx::query_as(&format!("SELECT {COLUMNS} FROM organize_runs WHERE id = ?"))
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError::NotFound)
}

async fn busy(state: &AppState, library_id: i64) -> Result<bool, ApiError> {
    Ok(sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM organize_runs WHERE library_id = ? AND state = 'applying'",
    )
    .bind(library_id)
    .fetch_one(&state.db)
    .await?
        > 0)
}

/// Previews organizing a library into its naming. Nothing on disk changes.
#[utoipa::path(operation_id = "preview_organize", post, path = "/libraries/{id}/organize", tag = "libraries",
    params(("id" = i64, Path, description = "Library id")),
    responses(
        (status = 201, body = OrganizeRun),
        (status = 400, description = "Not a movies or TV library", body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
        (status = 409, description = "Organizing already", body = crate::error::Problem),
    ))]
pub async fn preview(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<(StatusCode, Json<OrganizeRun>), ApiError> {
    current.require_admin()?;
    let kind: String = sqlx::query_scalar("SELECT kind FROM libraries WHERE id = ?")
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError::NotFound)?;
    if !matches!(kind.as_str(), "movies" | "shows") {
        return Err(ApiError::BadRequest(
            "only movies and TV libraries can be organized".into(),
        ));
    }
    if busy(&state, id).await? {
        return Err(ApiError::Conflict("this library is being organized".into()));
    }
    state.scanner.wait_idle(id).await;
    let entries = organize::plan(&state, id).await?;
    let run = organize::save_plan(&state, id, &entries, None).await?;
    Ok((
        StatusCode::CREATED,
        Json(view(find(&state, run).await?, true)),
    ))
}

/// A run with its entries.
#[utoipa::path(operation_id = "get_organize_run", get, path = "/organize/{run}", tag = "libraries",
    params(("run" = i64, Path, description = "Run id")),
    responses((status = 200, body = OrganizeRun), (status = 404, body = crate::error::Problem)))]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(run): ApiPath<i64>,
) -> Result<Json<OrganizeRun>, ApiError> {
    current.require_admin()?;
    Ok(Json(view(find(&state, run).await?, true)))
}

/// A library's runs, newest first, without their entries.
#[utoipa::path(operation_id = "list_organize_runs", get, path = "/libraries/{id}/organize", tag = "libraries",
    params(("id" = i64, Path, description = "Library id")),
    responses((status = 200, body = Vec<OrganizeRun>)))]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Vec<OrganizeRun>>, ApiError> {
    current.require_admin()?;
    let rows: Vec<RunRow> = sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM organize_runs WHERE library_id = ? ORDER BY id DESC LIMIT 20"
    ))
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(rows.into_iter().map(|r| view(r, false)).collect()))
}

/// Applies a preview in the background: exactly its moves, each checked again.
#[utoipa::path(operation_id = "apply_organize", post, path = "/organize/{run}/apply", tag = "libraries",
    params(("run" = i64, Path, description = "Run id")),
    responses(
        (status = 202, body = OrganizeRun),
        (status = 404, body = crate::error::Problem),
        (status = 409, description = "Not a preview, or the library is being organized", body = crate::error::Problem),
    ))]
pub async fn apply(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(run): ApiPath<i64>,
) -> Result<(StatusCode, Json<OrganizeRun>), ApiError> {
    current.require_admin()?;
    let row = find(&state, run).await?;
    if row.state != "planned" {
        return Err(ApiError::Conflict(
            "this preview was already applied".into(),
        ));
    }
    if busy(&state, row.library_id).await? {
        return Err(ApiError::Conflict("this library is being organized".into()));
    }
    sqlx::query("UPDATE organize_runs SET state = 'applying' WHERE id = ? AND state = 'planned'")
        .bind(run)
        .execute(&state.db)
        .await?;
    organize::spawn_apply(state.clone(), run);
    Ok((
        StatusCode::ACCEPTED,
        Json(view(find(&state, run).await?, true)),
    ))
}

/// Previews putting back the files an applied run moved.
#[utoipa::path(operation_id = "undo_organize", post, path = "/organize/{run}/undo", tag = "libraries",
    params(("run" = i64, Path, description = "Run id")),
    responses(
        (status = 201, body = OrganizeRun),
        (status = 404, body = crate::error::Problem),
        (status = 409, description = "Not applied yet", body = crate::error::Problem),
    ))]
pub async fn undo(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(run): ApiPath<i64>,
) -> Result<(StatusCode, Json<OrganizeRun>), ApiError> {
    current.require_admin()?;
    let row = find(&state, run).await?;
    if row.state != "done" {
        return Err(ApiError::Conflict(
            "only an applied run can be undone".into(),
        ));
    }
    let entries = organize::reverse(&row.entries.0);
    let undo = organize::save_plan(&state, row.library_id, &entries, Some(run)).await?;
    Ok((
        StatusCode::CREATED,
        Json(view(find(&state, undo).await?, true)),
    ))
}
