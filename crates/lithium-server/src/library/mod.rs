//! Libraries: folders of media indexed into items.

pub mod artwork;
pub mod local;
pub mod organize;
pub mod parse;
pub mod scan;

use std::path::Path;

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{CurrentUser, Role};
use crate::error::ApiError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
pub enum LibraryKind {
    Movies,
    Shows,
    Music,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
pub enum ItemKind {
    Movie,
    Show,
    Season,
    Episode,
    Artist,
    Album,
    Track,
    Video,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct Library {
    pub id: i64,
    pub name: String,
    pub kind: LibraryKind,
    /// Absolute folder paths on the server.
    pub folders: Vec<String>,
    pub created_at: String,
    /// True while a scan is running.
    pub scanning: bool,
    /// End of the last completed scan (ISO 8601, UTC).
    pub last_scan_at: Option<String>,
    /// Problem found by the last scan, e.g. an unavailable folder.
    pub last_scan_error: Option<String>,
    /// Where downloaded artwork is kept.
    pub artwork_storage: artwork::ArtworkStorage,
    /// JPEG quality of stored artwork (40 to 100); null keeps originals.
    pub artwork_quality: Option<i64>,
    /// Whether Lithium writes .nfo files next to the media.
    pub write_nfo: bool,
    /// Quality profile used for this library's titles by default.
    pub quality_profile_id: Option<i64>,
    /// Name imported downloads with the templates instead of keeping release names.
    pub rename_imports: bool,
    /// After an upgrade, delete the older file when Lithium imported it and it is unchanged.
    pub replace_upgrades: bool,
    /// This library's naming templates; none uses the server's.
    pub movie_template: Option<String>,
    pub episode_template: Option<String>,
    pub stats: LibraryStats,
}

#[derive(Debug, Clone, Serialize, ToSchema, sqlx::FromRow)]
pub struct LibraryStats {
    /// Top-level items: movies, shows, artists or videos.
    pub item_count: i64,
    pub file_count: i64,
    /// Total size of the media files in bytes.
    pub total_size: i64,
    /// Items whose metadata is still pending or failed.
    pub metadata_pending: i64,
    /// Items still queued by a metadata refresh.
    pub metadata_refreshing: i64,
    /// Items whose artwork or NFO is still being moved after a settings change.
    pub artwork_moving: i64,
    /// Up to eight top-level items for card artwork: items with posters first, newest matches first.
    #[sqlx(skip)]
    pub samples: Vec<LibrarySample>,
}

#[derive(Debug, Clone, Serialize, ToSchema, sqlx::FromRow)]
pub struct LibrarySample {
    pub id: i64,
    pub title: String,
    pub poster_url: Option<String>,
}

#[derive(sqlx::FromRow)]
struct LibraryRow {
    id: i64,
    name: String,
    kind: LibraryKind,
    created_at: String,
    last_scan_at: Option<String>,
    last_scan_error: Option<String>,
    artwork_storage: artwork::ArtworkStorage,
    artwork_quality: Option<i64>,
    write_nfo: bool,
    quality_profile_id: Option<i64>,
    rename_imports: bool,
    replace_upgrades: bool,
    movie_template: Option<String>,
    episode_template: Option<String>,
}

const LIBRARY_COLUMNS: &str = "id, name, kind, created_at, last_scan_at, last_scan_error,
    artwork_storage, artwork_quality, write_nfo, quality_profile_id, rename_imports, replace_upgrades,
    movie_template, episode_template";

async fn with_folders(
    state: &AppState,
    row: LibraryRow,
    max_age: Option<i64>,
) -> Result<Library, ApiError> {
    let age = age_filter("items", max_age);
    let folders =
        sqlx::query_scalar("SELECT path FROM library_folders WHERE library_id = ? ORDER BY path")
            .bind(row.id)
            .fetch_all(&state.db)
            .await?;
    let mut stats: LibraryStats = sqlx::query_as(&format!(
        "SELECT
            (SELECT count(*) FROM items WHERE library_id = ?1 AND parent_id IS NULL AND {age}) AS item_count,
            (SELECT count(*) FROM media_files WHERE library_id = ?1) AS file_count,
            (SELECT coalesce(sum(size), 0) FROM media_files WHERE library_id = ?1) AS total_size,
            (SELECT count(*) FROM items WHERE library_id = ?1
                AND metadata_status IN ('pending', 'failed')) AS metadata_pending,
            (SELECT count(*) FROM items WHERE library_id = ?1 AND refresh_mode IS NOT NULL) AS metadata_refreshing,
            (SELECT count(*) FROM items WHERE library_id = ?1 AND artwork_pending != 0) AS artwork_moving"
    ))
    .bind(row.id)
    .fetch_one(&state.db)
    .await?;
    stats.samples = sqlx::query_as(&format!(
        "SELECT id, title,
            CASE WHEN coalesce(local_poster, poster, poster_remote) IS NOT NULL
                 THEN '/api/v1/items/' || id || '/images/poster?v=' || local_mtime || '-' || coalesce(metadata_updated_at, '') END AS poster_url
         FROM items WHERE library_id = ? AND parent_id IS NULL AND {age}
         ORDER BY coalesce(local_poster, poster, poster_remote) IS NULL, metadata_updated_at DESC, sort_title LIMIT 8"
    ))
    .bind(row.id)
    .fetch_all(&state.db)
    .await?;
    Ok(Library {
        stats,
        scanning: state.scanner.is_scanning(row.id),
        id: row.id,
        name: row.name,
        kind: row.kind,
        folders,
        created_at: row.created_at,
        last_scan_at: row.last_scan_at,
        last_scan_error: row.last_scan_error,
        artwork_storage: row.artwork_storage,
        artwork_quality: row.artwork_quality,
        write_nfo: row.write_nfo,
        quality_profile_id: row.quality_profile_id,
        rename_imports: row.rename_imports,
        replace_upgrades: row.replace_upgrades,
        movie_template: row.movie_template,
        episode_template: row.episode_template,
    })
}

/// SQL condition hiding movies and shows above a kids profile's age (`max_age`) from the item
/// aliased `item`. Seasons and episodes follow their show; unrated movies and shows are hidden;
/// music and other libraries are governed by library access only. Always true without a limit.
pub fn age_filter(item: &str, max_age: Option<i64>) -> String {
    match max_age {
        None => "1".into(),
        Some(max_age) => format!(
            "((SELECT kind FROM libraries WHERE id = {item}.library_id) IN ('music', 'other')
              OR coalesce({item}.min_age,
                          (SELECT p.min_age FROM items p WHERE p.id = {item}.parent_id),
                          (SELECT g.min_age FROM items p JOIN items g ON g.id = p.parent_id
                           WHERE p.id = {item}.parent_id)) <= {max_age})"
        ),
    }
}

/// "1 library", "3 libraries".
pub fn plural_libraries(n: i64) -> String {
    if n == 1 {
        "1 library".into()
    } else {
        format!("{n} libraries")
    }
}

pub fn is_admin(user: &CurrentUser) -> bool {
    matches!(user.user.role, Role::Owner | Role::Admin)
}

/// SQL condition: `user` may see the library whose id is the SQL expression `library`. Admins
/// see every library; others the ones they were given. The id and role come from the server's
/// own session, never from the request, so they are written into the SQL as numbers.
pub fn library_access(library: &str, user: &CurrentUser) -> String {
    if is_admin(user) {
        "1".into()
    } else {
        format!(
            "EXISTS (SELECT 1 FROM library_access a WHERE a.library_id = {library} AND a.user_id = {})",
            user.user.id
        )
    }
}

/// SQL condition: item alias `item` is in a library `user` may see and within their age limit.
pub fn item_visible(item: &str, user: &CurrentUser) -> String {
    format!(
        "{} AND {}",
        library_access(&format!("{item}.library_id"), user),
        age_filter(item, user.user.max_age)
    )
}

/// The library if it exists and `user` may see it; `404` otherwise (hidden looks missing).
pub async fn visible_library(
    state: &AppState,
    user: &CurrentUser,
    id: i64,
) -> Result<Library, ApiError> {
    let row: Option<LibraryRow> = sqlx::query_as(&format!(
        "SELECT {LIBRARY_COLUMNS} FROM libraries l
         WHERE id = ? AND {}",
        library_access("l.id", user)
    ))
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    with_folders(state, row.ok_or(ApiError::NotFound)?, user.user.max_age).await
}

/// Every library `user` may see, by name.
pub async fn visible_libraries(
    state: &AppState,
    user: &CurrentUser,
) -> Result<Vec<Library>, ApiError> {
    let rows: Vec<LibraryRow> = sqlx::query_as(&format!(
        "SELECT {LIBRARY_COLUMNS} FROM libraries l
         WHERE {}
         ORDER BY name COLLATE NOCASE, id",
        library_access("l.id", user)
    ))
    .fetch_all(&state.db)
    .await?;
    let mut libraries = Vec::with_capacity(rows.len());
    for row in rows {
        libraries.push(with_folders(state, row, user.user.max_age).await?);
    }
    Ok(libraries)
}

/// Checks each folder is an absolute, readable directory; trims trailing separators and duplicates.
pub fn validate_folders(folders: &[String]) -> Result<Vec<String>, ApiError> {
    if folders.is_empty() {
        return Err(ApiError::BadRequest(
            "folders must contain at least one folder".into(),
        ));
    }
    let mut valid: Vec<String> = Vec::new();
    for folder in folders {
        let trimmed = folder.trim();
        let trimmed = match trimmed.trim_end_matches(['/', '\\']) {
            "" => trimmed,
            t => t,
        };
        let path = Path::new(trimmed);
        let readable = path.is_absolute() && path.is_dir() && std::fs::read_dir(path).is_ok();
        if !readable {
            return Err(ApiError::BadRequest(format!(
                "folder {folder} must be an absolute path to an existing, readable directory"
            )));
        }
        if !valid.iter().any(|v| v == trimmed) {
            valid.push(trimmed.to_owned());
        }
    }
    Ok(valid)
}

pub fn validate_name(name: &str) -> Result<String, ApiError> {
    let trimmed = name.trim();
    if (1..=100).contains(&trimmed.chars().count()) {
        Ok(trimmed.to_owned())
    } else {
        Err(ApiError::BadRequest(
            "name must be 1 to 100 characters".into(),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folder_validation() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_str().unwrap().to_owned();
        let with_slash = format!("{path}/");
        assert_eq!(
            validate_folders(&[with_slash, path.clone()]).unwrap(),
            vec![path.clone()]
        );

        let file = dir.path().join("file.txt");
        std::fs::write(&file, "").unwrap();
        for bad in [file.to_str().unwrap(), "relative/path", "/does/not/exist"] {
            let err = validate_folders(&[bad.to_owned()]).unwrap_err();
            assert!(
                matches!(&err, ApiError::BadRequest(d) if d.contains(bad)),
                "{bad}"
            );
        }
        assert!(validate_folders(&[]).is_err());
        assert_eq!(
            validate_folders(&["/".to_owned()]).unwrap(),
            vec!["/".to_owned()]
        );
    }
}
