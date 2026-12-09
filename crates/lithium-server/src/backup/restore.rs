//! Restoring a whole server from a backup: inspect (unpack into `restore/staged` and check it),
//! apply (rewrite paths in the staged database for this machine, then ask for a restart), and
//! finish at the next start, before the database opens (swap the files, keeping the old ones).
//!
//! The database can't be swapped under a running server (every task holds the pool), so the swap
//! happens when nothing has it open.

use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use utoipa::ToSchema;

use super::archive::{self, Manifest, OpenError};
use crate::AppState;
use crate::db::DATABASE_FILE_NAME;

/// Where a restore is prepared, inside the data folder.
pub fn dir(data_dir: &Path) -> PathBuf {
    data_dir.join("restore")
}

fn staged(data_dir: &Path) -> PathBuf {
    dir(data_dir).join("staged")
}

/// Written once a staged restore is ready to replace the server's files.
fn ready(data_dir: &Path) -> PathBuf {
    dir(data_dir).join("ready")
}

/// Where an uploaded backup lands.
pub fn upload(data_dir: &Path) -> PathBuf {
    dir(data_dir).join("upload.zip")
}

/// What the backup holds, and how its library folders fare on this machine.
#[derive(Debug, Serialize, ToSchema)]
#[schema(as = BackupInspection)]
pub struct Inspection {
    pub manifest: Manifest,
    pub folders: Vec<Folder>,
    /// The backup is this server's own (same server id).
    pub same_server: bool,
}

#[derive(Debug, Serialize, ToSchema)]
#[schema(as = BackupFolder)]
pub struct Folder {
    pub path: String,
    /// The folder can be reached from this server.
    pub found: bool,
}

/// Unpacks `file` into the staging folder and checks it.
pub async fn inspect(
    state: &AppState,
    file: &Path,
    password: Option<&str>,
) -> Result<Inspection, OpenError> {
    let staged = staged(&state.data_dir);
    let _ = std::fs::remove_file(ready(&state.data_dir));
    let manifest = super::open_backup(file, &staged, password).await?;
    std::fs::write(
        staged.join(archive::MANIFEST),
        serde_json::to_vec(&manifest).map_err(std::io::Error::other)?,
    )?;
    let mut folders = Vec::new();
    for path in &manifest.library_folders {
        folders.push(Folder {
            found: state.shares.exists(path).await,
            path: path.clone(),
        });
    }
    Ok(Inspection {
        same_server: manifest.server_id == state.identity.server_id,
        manifest,
        folders,
    })
}

/// A library folder's new place on this machine.
#[derive(Debug, Clone, Deserialize, ToSchema)]
#[schema(as = FolderRemap)]
pub struct Remap {
    pub from: String,
    pub to: String,
}

/// Why a restore can't be applied.
#[derive(Debug, thiserror::Error)]
pub enum ApplyError {
    #[error("Choose a backup to restore first.")]
    NothingStaged,
    #[error("{0}")]
    Invalid(String),
    #[error(transparent)]
    Other(#[from] anyhow::Error),
}

/// Rewrites paths in the staged database for this machine, marks the restore ready, and asks the
/// server to restart so it can finish.
pub async fn apply(state: &AppState, remaps: &[Remap]) -> Result<(), ApplyError> {
    let staged = staged(&state.data_dir);
    let manifest: Manifest = std::fs::read(staged.join(archive::MANIFEST))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .ok_or(ApplyError::NothingStaged)?;
    let mut pairs = Vec::new();
    for remap in remaps {
        if !manifest.library_folders.contains(&remap.from) {
            return Err(ApplyError::Invalid(format!(
                "{} isn't one of the backup's folders",
                remap.from
            )));
        }
        let to = remap.to.trim();
        if !(crate::share::is_share(to) || Path::new(to).is_absolute()) {
            return Err(ApplyError::Invalid(format!("{to} isn't a full path")));
        }
        if to != remap.from {
            pairs.push((remap.from.clone(), to.to_owned()));
        }
    }
    let here = state.data_dir.to_string_lossy().into_owned();
    if !manifest.data_dir.is_empty() && manifest.data_dir != here {
        pairs.push((manifest.data_dir.clone(), here));
    }
    let db = super::open_file(&staged.join(DATABASE_FILE_NAME)).await?;
    let rewritten = rewrite(&db, &pairs).await;
    db.close().await;
    rewritten?;
    std::fs::write(ready(&state.data_dir), b"").context("cannot mark the restore ready")?;
    tracing::warn!(backup = %manifest.created, "restore ready: restarting");
    state
        .restart
        .store(true, std::sync::atomic::Ordering::SeqCst);
    state.shutdown.notify_one();
    Ok(())
}

/// Columns holding one absolute path.
const PATH_COLUMNS: [(&str, &str); 11] = [
    ("library_folders", "path"),
    ("media_files", "path"),
    ("items", "local_poster"),
    ("items", "local_backdrop"),
    ("items", "local_nfo"),
    ("items", "match_saved_to"),
    ("scan_dirs", "path"),
    ("written_files", "path"),
    ("imported_files", "path"),
    ("subtitles", "path"),
    ("settings", "value"),
];

/// Columns holding JSON with paths in its strings.
const JSON_COLUMNS: [(&str, &str); 2] = [("scan_dirs", "sidecars"), ("organize_runs", "entries")];

/// Replaces each `from` prefix with `to` in every stored path: the value equals `from`, or starts
/// with `from` and a separator. In JSON columns, the same inside their strings.
pub async fn rewrite(db: &SqlitePool, pairs: &[(String, String)]) -> Result<()> {
    let only_path_settings = format!(
        " AND key IN ('{}', '{}')",
        crate::acquire::torrents::SETTING_DIR,
        crate::acquire::torrents::SETTING_WATCH_FOLDER
    );
    let mut tx = db.begin().await?;
    for (from, to) in pairs {
        for (table, column) in PATH_COLUMNS {
            let only = if table == "settings" {
                only_path_settings.as_str()
            } else {
                ""
            };
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "UPDATE {table} SET {column} = ?2 || substr({column}, length(?1) + 1)
                 WHERE ({column} = ?1 OR substr({column}, 1, length(?1) + 1) IN (?1 || '/', ?1 || '\\')){only}"
            )))
            .bind(from)
            .bind(to)
            .execute(&mut *tx)
            .await
            .with_context(|| format!("cannot rewrite {table}.{column}"))?;
        }
        // In JSON the path starts right after a quote, and ends at a separator or a quote.
        let open = |s: &str| -> Result<String> {
            let quoted = serde_json::to_string(s)?;
            Ok(quoted[..quoted.len() - 1].to_owned())
        };
        let (from_q, to_q) = (open(from)?, open(to)?);
        for (table, column) in JSON_COLUMNS {
            for end in ["/", "\\\\", "\""] {
                sqlx::query(sqlx::AssertSqlSafe(format!(
                    "UPDATE {table} SET {column} = replace({column}, ?1, ?2) WHERE instr({column}, ?1) > 0"
                )))
                .bind(format!("{from_q}{end}"))
                .bind(format!("{to_q}{end}"))
                .execute(&mut *tx)
                .await
                .with_context(|| format!("cannot rewrite {table}.{column}"))?;
            }
        }
    }
    tx.commit().await?;
    Ok(())
}

/// The files and folders a restore replaces.
const REPLACED: [&str; 10] = [
    DATABASE_FILE_NAME,
    "lithium.db-wal",
    "lithium.db-shm",
    "identity.key",
    "secrets.key",
    "lithium.toml",
    "subtitles",
    "torrents",
    "images",
    "thumbnails",
];

/// At start, before the database opens: when a restore is ready, moves the current files into
/// `before-restore-<date>` and the staged ones into place. On any failure, everything moves back.
/// Returns whether a restore was finished.
pub fn finish(data_dir: &Path) -> Result<bool> {
    if !ready(data_dir).exists() {
        return Ok(false);
    }
    let staged = staged(data_dir);
    let complete =
        staged.join(DATABASE_FILE_NAME).is_file() && staged.join(archive::MANIFEST).is_file();
    if !complete {
        tracing::warn!("an incomplete restore was found and discarded");
        std::fs::remove_dir_all(dir(data_dir))?;
        return Ok(false);
    }
    let aside = data_dir.join(format!(
        "before-restore-{}",
        chrono::Local::now().format("%Y-%m-%d-%H%M%S")
    ));
    std::fs::create_dir_all(&aside)?;
    let mut moved: Vec<(PathBuf, PathBuf)> = Vec::new();
    let mut swap = || -> std::io::Result<()> {
        for name in REPLACED {
            let current = data_dir.join(name);
            if current.exists() {
                std::fs::rename(&current, aside.join(name))?;
                moved.push((current, aside.join(name)));
            }
        }
        for name in REPLACED {
            let new = staged.join(name);
            if new.exists() {
                std::fs::rename(&new, data_dir.join(name))?;
                moved.push((new, data_dir.join(name)));
            }
        }
        Ok(())
    };
    if let Err(e) = swap() {
        for (from, to) in moved.iter().rev() {
            if let Err(undo) = std::fs::rename(to, from) {
                tracing::error!(from = %to.display(), to = %from.display(), error = %undo, "cannot move back");
            }
        }
        let _ = std::fs::remove_dir(&aside);
        return Err(e).context(
            "the restore couldn't replace the server's files; the previous ones are back",
        );
    }
    std::fs::remove_dir_all(dir(data_dir))?;
    tracing::info!(previous = %aside.display(), "restore finished");
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn db_with(statements: &[&str]) -> (tempfile::TempDir, SqlitePool) {
        let dir = tempfile::tempdir().unwrap();
        let pool = crate::db::open(dir.path()).await.unwrap();
        for s in statements {
            sqlx::query(sqlx::AssertSqlSafe(*s))
                .execute(&pool)
                .await
                .unwrap();
        }
        (dir, pool)
    }

    async fn one(db: &SqlitePool, sql: &str) -> String {
        sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
            .fetch_one(db)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn rewrite_moves_every_path_under_the_prefix_only() {
        let (_dir, db) = db_with(&[
            "INSERT INTO libraries (id, name, kind, created_at) VALUES (1, 'Movies', 'movies', 'x')",
            "INSERT INTO library_folders (id, library_id, path) VALUES (1, 1, '/Volumes/Media/Movies'), (2, 1, '/Volumes/Media/Movies 2')",
            "INSERT INTO items (id, library_id, kind, title, sort_title, match_key, added_at, local_poster, local_nfo, match_saved_to)
             VALUES (1, 1, 'movie', 'Alien', 'alien', 'alien', 'x', '/Volumes/Media/Movies/Alien/poster.jpg', '/Volumes/Media/Movies/Alien/movie.nfo', '/Volumes/Media/Movies/Alien')",
            "INSERT INTO media_files (id, item_id, library_id, folder_id, path, size, modified_at, added_at)
             VALUES (1, 1, 1, 1, '/Volumes/Media/Movies/Alien/Alien.mkv', 1, 0, 'x'),
                    (2, 1, 1, 2, '/Volumes/Media/Movies 2/Other.mkv', 1, 0, 'x')",
            "INSERT INTO scan_dirs (folder_id, path, mtime, sidecars) VALUES (1, '/Volumes/Media/Movies/Alien', 0, '[\"/Volumes/Media/Movies/Alien/a.srt\"]')",
            "INSERT INTO written_files (path, library_id, item_id, kind, sha256, written_at) VALUES ('/Volumes/Media/Movies/Alien/poster.jpg', 1, 1, 'poster', 'h', 'x')",
            "INSERT INTO imported_files (path, library_id, size, mtime, imported_at) VALUES ('/Volumes/Media/Movies/Alien/Alien.mkv', 1, 1, 0, 'x')",
            "INSERT INTO organize_runs (id, library_id, state, entries, created_at) VALUES (1, 1, 'applied', '[{\"from\":\"/Volumes/Media/Movies/a.mkv\",\"to\":\"/Volumes/Media/Movies/A/a.mkv\"}]', 'x')",
            "INSERT INTO subtitles (id, file_id, language, provider, provider_file_id, path, added_at) VALUES (1, 1, 'en', 'p', 'f', '/old/data/subtitles/1/en.srt', 'x')",
            "INSERT INTO settings (key, value) VALUES ('downloads_dir', '/old/data/downloads'), ('other', '/old/data/x')",
        ])
        .await;
        rewrite(
            &db,
            &[
                ("/Volumes/Media/Movies".into(), "/srv/movies".into()),
                ("/old/data".into(), "/var/lib/lithium".into()),
            ],
        )
        .await
        .unwrap();
        let checks = [
            (
                "SELECT path FROM library_folders WHERE id = 1",
                "/srv/movies",
            ),
            // A longer name isn't under the prefix.
            (
                "SELECT path FROM library_folders WHERE id = 2",
                "/Volumes/Media/Movies 2",
            ),
            (
                "SELECT path FROM media_files WHERE id = 1",
                "/srv/movies/Alien/Alien.mkv",
            ),
            (
                "SELECT path FROM media_files WHERE id = 2",
                "/Volumes/Media/Movies 2/Other.mkv",
            ),
            (
                "SELECT local_poster FROM items",
                "/srv/movies/Alien/poster.jpg",
            ),
            ("SELECT local_nfo FROM items", "/srv/movies/Alien/movie.nfo"),
            ("SELECT match_saved_to FROM items", "/srv/movies/Alien"),
            ("SELECT path FROM scan_dirs", "/srv/movies/Alien"),
            (
                "SELECT sidecars FROM scan_dirs",
                "[\"/srv/movies/Alien/a.srt\"]",
            ),
            (
                "SELECT path FROM written_files",
                "/srv/movies/Alien/poster.jpg",
            ),
            (
                "SELECT path FROM imported_files",
                "/srv/movies/Alien/Alien.mkv",
            ),
            (
                "SELECT entries FROM organize_runs",
                "[{\"from\":\"/srv/movies/a.mkv\",\"to\":\"/srv/movies/A/a.mkv\"}]",
            ),
            (
                "SELECT path FROM subtitles",
                "/var/lib/lithium/subtitles/1/en.srt",
            ),
            (
                "SELECT value FROM settings WHERE key = 'downloads_dir'",
                "/var/lib/lithium/downloads",
            ),
            // Other settings are left alone.
            (
                "SELECT value FROM settings WHERE key = 'other'",
                "/old/data/x",
            ),
        ];
        for (sql, expected) in checks {
            assert_eq!(one(&db, sql).await, expected, "{sql}");
        }
    }

    fn stage(data: &Path) {
        std::fs::write(data.join("lithium.db"), b"old db").unwrap();
        std::fs::write(data.join("identity.key"), b"old key").unwrap();
        std::fs::create_dir_all(data.join("images/1")).unwrap();
        std::fs::write(data.join("images/1/p.jpg"), b"old").unwrap();
        let staged = staged(data);
        std::fs::create_dir_all(staged.join("subtitles/1")).unwrap();
        std::fs::write(staged.join("lithium.db"), b"new db").unwrap();
        std::fs::write(staged.join("identity.key"), b"new key").unwrap();
        std::fs::write(staged.join("subtitles/1/en.srt"), b"new").unwrap();
        std::fs::write(staged.join(archive::MANIFEST), b"{}").unwrap();
        std::fs::write(ready(data), b"").unwrap();
    }

    #[test]
    fn finish_swaps_and_keeps_the_previous_files() {
        let tmp = tempfile::tempdir().unwrap();
        let data = tmp.path();
        assert!(!finish(data).unwrap(), "nothing staged");
        stage(data);
        assert!(finish(data).unwrap());
        assert_eq!(std::fs::read(data.join("lithium.db")).unwrap(), b"new db");
        assert_eq!(
            std::fs::read(data.join("identity.key")).unwrap(),
            b"new key"
        );
        assert!(data.join("subtitles/1/en.srt").is_file());
        assert!(!data.join("images").exists(), "the backup had no artwork");
        assert!(!dir(data).exists());
        let aside = std::fs::read_dir(data)
            .unwrap()
            .flatten()
            .find(|e| {
                e.file_name()
                    .to_string_lossy()
                    .starts_with("before-restore-")
            })
            .unwrap()
            .path();
        assert_eq!(std::fs::read(aside.join("lithium.db")).unwrap(), b"old db");
        assert!(aside.join("images/1/p.jpg").is_file());
    }

    #[cfg(unix)]
    #[test]
    fn a_failed_swap_puts_everything_back() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let data = tmp.path().join("data");
        std::fs::create_dir_all(&data).unwrap();
        stage(&data);
        // Nothing can be moved out of the staged folder: the swap fails halfway.
        let staged_dir = staged(&data);
        std::fs::set_permissions(&staged_dir, std::fs::Permissions::from_mode(0o555)).unwrap();
        let result = finish(&data);
        std::fs::set_permissions(&staged_dir, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert!(result.is_err());
        assert_eq!(std::fs::read(data.join("lithium.db")).unwrap(), b"old db");
        assert_eq!(
            std::fs::read(data.join("identity.key")).unwrap(),
            b"old key"
        );
        assert!(data.join("images/1/p.jpg").is_file());
        assert!(staged_dir.join("lithium.db").is_file(), "the stage is kept");
    }

    #[test]
    fn an_incomplete_stage_is_discarded() {
        let tmp = tempfile::tempdir().unwrap();
        let data = tmp.path();
        std::fs::write(data.join("lithium.db"), b"old db").unwrap();
        std::fs::create_dir_all(staged(data)).unwrap();
        std::fs::write(ready(data), b"").unwrap();
        assert!(!finish(data).unwrap());
        assert_eq!(std::fs::read(data.join("lithium.db")).unwrap(), b"old db");
        assert!(!dir(data).exists());
    }
}
