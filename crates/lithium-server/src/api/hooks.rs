//! The scan webhook: other apps (Sonarr, Radarr, Lidarr, a NAS script) tell Lithium a library
//! changed. One token per server, made by an admin; only its hash is stored.

use std::collections::VecDeque;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, header};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::auth::{self, CurrentUser};
use crate::error::{ApiError, ApiQuery};
use crate::library::scan::Mode;

/// The `settings` key holding the token's hash.
const KEY: &str = "scan_hook_hash";
/// Calls allowed per [`WINDOW`]: plenty for *arr apps, a ceiling for a script gone wrong.
const LIMIT: usize = 60;
const WINDOW: Duration = Duration::from_secs(60);

#[derive(Debug, Serialize, ToSchema)]
pub struct ScanHook {
    /// Whether a webhook URL exists.
    pub enabled: bool,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct NewScanHook {
    /// The token, shown once: `POST /api/v1/hooks/scan` with `Authorization: Bearer <token>` or
    /// `?token=<token>`.
    pub token: String,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ScanHookQuery {
    /// The token, when it isn't sent as `Authorization: Bearer`.
    pub token: Option<String>,
    /// A folder or file inside a library (local, or `smb://…`): only that folder is looked at.
    pub path: Option<String>,
    /// A library to check; with neither, every library is.
    pub library: Option<i64>,
}

/// Whether the webhook URL is on.
#[utoipa::path(operation_id = "get_scan_hook", get, path = "/settings/scan-hook", tag = "libraries",
    responses((status = 200, body = ScanHook), (status = 403, body = crate::error::Problem)))]
pub async fn get_hook(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<ScanHook>, ApiError> {
    current.require_admin()?;
    Ok(Json(ScanHook {
        enabled: stored_hash(&state).await?.is_some(),
    }))
}

/// Makes the webhook token, replacing (revoking) any earlier one. The token is shown only here.
#[utoipa::path(operation_id = "create_scan_hook", post, path = "/settings/scan-hook", tag = "libraries",
    responses((status = 200, body = NewScanHook), (status = 403, body = crate::error::Problem)))]
pub async fn create_hook(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<NewScanHook>, ApiError> {
    current.require_admin()?;
    let token = auth::random_secret("lsh_");
    sqlx::query("INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2")
        .bind(KEY)
        .bind(auth::token_hash(&token))
        .execute(&state.db)
        .await?;
    Ok(Json(NewScanHook { token }))
}

/// Turns the webhook off: the token stops working.
#[utoipa::path(operation_id = "delete_scan_hook", delete, path = "/settings/scan-hook", tag = "libraries",
    responses((status = 204), (status = 403, body = crate::error::Problem)))]
pub async fn delete_hook(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<StatusCode, ApiError> {
    current.require_admin()?;
    sqlx::query("DELETE FROM settings WHERE key = ?")
        .bind(KEY)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Asks Lithium to look at a library again: a folder or file (`path`), one library (`library`), or
/// every library. Authorized by the webhook token, not a session.
#[utoipa::path(operation_id = "scan_hook", post, path = "/hooks/scan", tag = "libraries", params(ScanHookQuery),
    responses(
        (status = 202, description = "Scan queued"),
        (status = 401, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
        (status = 429, body = crate::error::Problem),
    ))]
pub async fn scan(
    State(state): State<AppState>,
    headers: HeaderMap,
    ApiQuery(query): ApiQuery<ScanHookQuery>,
) -> Result<StatusCode, ApiError> {
    let bearer = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "));
    let token = bearer
        .or(query.token.as_deref())
        .ok_or(ApiError::Unauthorized)?;
    let stored = stored_hash(&state).await?.ok_or(ApiError::Unauthorized)?;
    if auth::token_hash(token) != stored {
        return Err(ApiError::Unauthorized);
    }
    {
        static CALLS: Mutex<VecDeque<Instant>> = Mutex::new(VecDeque::new());
        admit(&mut CALLS.lock().expect("hook calls lock"), Instant::now())?;
    }

    let folders: Vec<(i64, String)> =
        sqlx::query_as("SELECT library_id, path FROM library_folders")
            .fetch_all(&state.db)
            .await?;
    match (query.path, query.library) {
        (Some(path), _) => {
            let (library, dir) = locate(&folders, &path).ok_or(ApiError::NotFound)?;
            state.scanner.request_mode(library, Mode::Dirs(vec![dir]));
        }
        (None, Some(library)) => {
            if !folders.iter().any(|(id, _)| *id == library) {
                return Err(ApiError::NotFound);
            }
            state.scanner.request(library);
        }
        (None, None) => {
            let mut ids: Vec<i64> = folders.iter().map(|(id, _)| *id).collect();
            ids.sort_unstable();
            ids.dedup();
            for id in ids {
                state.scanner.request(id);
            }
        }
    }
    Ok(StatusCode::ACCEPTED)
}

async fn stored_hash(state: &AppState) -> Result<Option<String>, ApiError> {
    Ok(
        sqlx::query_scalar("SELECT value FROM settings WHERE key = ?")
            .bind(KEY)
            .fetch_optional(&state.db)
            .await?,
    )
}

/// The library holding `path` and the path itself (a folder, or a file whose folder is listed),
/// only when it is inside a library folder and has no `..`. Nothing tells what exists.
fn locate(folders: &[(i64, String)], path: &str) -> Option<(i64, PathBuf)> {
    let path = path.trim_end_matches('/');
    if Path::new(path)
        .components()
        .any(|c| matches!(c, Component::ParentDir))
    {
        return None;
    }
    folders.iter().find_map(|(library, root)| {
        let root = root.trim_end_matches('/');
        let inside = path == root
            || path
                .strip_prefix(root)
                .is_some_and(|rest| rest.starts_with('/'));
        inside.then(|| (*library, PathBuf::from(path)))
    })
}

/// At most [`LIMIT`] calls per [`WINDOW`] (`calls`: when the recent ones came); past it, 429
/// with when to try again.
fn admit(calls: &mut VecDeque<Instant>, now: Instant) -> Result<(), ApiError> {
    while calls
        .front()
        .is_some_and(|at| now.duration_since(*at) >= WINDOW)
    {
        calls.pop_front();
    }
    if calls.len() >= LIMIT {
        let wait = WINDOW.saturating_sub(now.duration_since(calls[0]));
        return Err(ApiError::TooManyRequests {
            retry_after: wait.as_secs().max(1),
        });
    }
    calls.push_back(now);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_resolve_only_inside_a_library_folder() {
        let folders = vec![
            (1, "/media/Movies".to_owned()),
            (2, "smb://nas/Walter/Music/".to_owned()),
        ];
        assert_eq!(
            locate(&folders, "/media/Movies/Dune (2021)"),
            Some((1, PathBuf::from("/media/Movies/Dune (2021)")))
        );
        assert_eq!(
            locate(&folders, "/media/Movies/"),
            Some((1, PathBuf::from("/media/Movies")))
        );
        assert_eq!(
            locate(&folders, "smb://nas/Walter/Music/Abba"),
            Some((2, PathBuf::from("smb://nas/Walter/Music/Abba")))
        );
        // Outside, a sibling sharing the prefix, and climbing out are all refused.
        assert_eq!(locate(&folders, "/media/Movies2/x"), None);
        assert_eq!(locate(&folders, "/etc/passwd"), None);
        assert_eq!(locate(&folders, "/media/Movies/../../etc"), None);
        assert_eq!(locate(&folders, "smb://nas/Walter/Music/../Private"), None);
    }

    #[test]
    fn calls_past_the_limit_wait() {
        let mut calls = VecDeque::new();
        let start = Instant::now();
        for _ in 0..LIMIT {
            admit(&mut calls, start).unwrap();
        }
        assert!(matches!(
            admit(&mut calls, start),
            Err(ApiError::TooManyRequests { retry_after: 60 })
        ));
        // A window later, calls are let through again.
        admit(&mut calls, start + WINDOW).unwrap();
    }
}
