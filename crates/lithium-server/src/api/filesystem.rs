//! Folder picker: lists server directories for choosing library folders.

use std::path::{Path, PathBuf};

use axum::Json;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiQuery};

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct FolderQuery {
    /// Absolute directory path. Defaults to the server user's home directory.
    pub path: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Directory {
    pub name: String,
    pub path: String,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Listing {
    pub path: String,
    /// `null` at a filesystem root.
    pub parent: Option<String>,
    pub directories: Vec<Directory>,
}

/// Subdirectories of a server path (admins only).
#[utoipa::path(
    operation_id = "list_folders",
    get,
    path = "/filesystem",
    tag = "libraries",
    params(FolderQuery),
    responses(
        (status = 200, body = Listing),
        (status = 400, description = "Not a readable directory", body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
    )
)]
pub async fn list(
    current: CurrentUser,
    ApiQuery(query): ApiQuery<FolderQuery>,
) -> Result<Json<Listing>, ApiError> {
    current.require_admin()?;
    let path = match query.path {
        Some(path) => PathBuf::from(path),
        None => dirs::home_dir().unwrap_or_else(|| PathBuf::from("/")),
    };
    let listing = tokio::task::spawn_blocking(move || read(&path))
        .await
        .map_err(anyhow::Error::from)??;
    Ok(Json(listing))
}

fn read(path: &Path) -> Result<Listing, ApiError> {
    let unreadable =
        || ApiError::BadRequest(format!("{} is not a readable directory", path.display()));
    if !path.is_absolute() {
        return Err(unreadable());
    }
    let entries = std::fs::read_dir(path).map_err(|_| unreadable())?;
    let mut directories: Vec<Directory> = entries
        .filter_map(Result::ok)
        .filter(|entry| entry.path().is_dir())
        .filter_map(|entry| {
            let name = entry.file_name().to_str()?.to_owned();
            (!name.starts_with('.')).then(|| Directory {
                path: entry.path().to_string_lossy().into_owned(),
                name,
            })
        })
        .collect();
    directories.sort_by_key(|d| d.name.to_lowercase());
    Ok(Listing {
        path: path.to_string_lossy().into_owned(),
        parent: path.parent().map(|p| p.to_string_lossy().into_owned()),
        directories,
    })
}
