//! Moving titles to another library of the same kind, on an admin's request. A title's files go
//! to a folder of the other library under the same path they had in theirs, names kept; Lithium's
//! records follow them, so the title keeps its id, and with it watched state, history, favorites
//! and playlists. Nothing is overwritten: a title whose place is taken stays where it was.

use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result, anyhow, bail};
use serde::Serialize;
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::NOW;
use crate::library::parse;
use crate::share;

/// How a title went.
#[derive(Debug, Serialize, ToSchema)]
pub struct Moved {
    pub id: i64,
    pub title: String,
    /// Why it stayed where it was; None: moved.
    pub error: Option<String>,
}

/// The library kind that holds titles of `kind`, for those that can move.
pub fn library_kind_of(kind: &str) -> Option<&'static str> {
    match kind {
        "movie" => Some("movies"),
        "show" => Some("shows"),
        "album" => Some("music"),
        _ => None,
    }
}

/// Moves `items` into `folder` of `library`, one after the other. The caller checked that each
/// is a title of the library's kind.
pub async fn move_titles(
    state: &AppState,
    items: &[i64],
    library: i64,
    folder: (i64, String),
) -> Result<Vec<Moved>> {
    let sources: Vec<i64> = {
        let mut ids = Vec::new();
        for id in items {
            let source: Option<i64> =
                sqlx::query_scalar("SELECT library_id FROM items WHERE id = ?")
                    .bind(id)
                    .fetch_optional(&state.db)
                    .await?;
            ids.extend(source);
        }
        ids
    };
    // Scans wait meanwhile (a watcher would see the files land before their records); in id
    // order, so two moves can't each hold what the other waits for. Dropped, they rescan.
    let mut held: Vec<i64> = sources.into_iter().chain([library]).collect();
    held.sort_unstable();
    held.dedup();
    let mut holds = Vec::new();
    for id in &held {
        holds.push(state.scanner.hold(*id).await);
    }
    let mut out = Vec::new();
    for &id in items {
        let title: String = sqlx::query_scalar("SELECT title FROM items WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await?
            .unwrap_or_default();
        let error = move_one(state, id, library, &folder)
            .await
            .err()
            .map(|e| format!("{e:#}"));
        out.push(Moved { id, title, error });
    }
    drop(holds);
    for id in held {
        state
            .events
            .publish("metadata.updated", serde_json::json!({ "library_id": id }));
    }
    Ok(out)
}

/// A title as it is now.
#[derive(sqlx::FromRow)]
struct Title {
    library_id: i64,
    parent_id: Option<i64>,
    kind: String,
    match_key: String,
}

/// What moves on disk: a folder of its own, or its files (with what's named after them).
enum Plan {
    Folder { from: PathBuf, to: PathBuf },
    Files(Vec<(PathBuf, PathBuf)>),
}

impl Plan {
    fn pairs(&self) -> Vec<(&Path, &Path)> {
        match self {
            Plan::Folder { from, to } => vec![(from, to)],
            Plan::Files(files) => files
                .iter()
                .map(|(a, b)| (a.as_path(), b.as_path()))
                .collect(),
        }
    }
}

/// The title and everything under it.
const FAMILY: &str = "WITH RECURSIVE family(id) AS (SELECT ?1 UNION ALL
    SELECT i.id FROM items i JOIN family f ON i.parent_id = f.id)";

async fn move_one(state: &AppState, id: i64, library: i64, folder: &(i64, String)) -> Result<()> {
    let title: Title =
        sqlx::query_as("SELECT library_id, parent_id, kind, match_key FROM items WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await?
            .context("it's gone")?;
    if title.library_id == library {
        bail!("it's already in that library");
    }
    let streamed: bool =
        sqlx::query_scalar("SELECT source != 'folders' FROM libraries WHERE id = ?")
            .bind(title.library_id)
            .fetch_one(&state.db)
            .await?;
    if streamed {
        bail!("a streaming library's titles don't move");
    }
    let target_name: String = sqlx::query_scalar("SELECT name FROM libraries WHERE id = ?")
        .bind(library)
        .fetch_one(&state.db)
        .await?;
    // An album joins the same artist there.
    let artist = match (title.kind.as_str(), title.parent_id) {
        ("album", Some(artist)) => Some(artist),
        _ => None,
    };
    let artist_there: Option<i64> = match artist {
        Some(artist) => {
            sqlx::query_scalar(
                "SELECT t.id FROM items t JOIN items a ON a.id = ?2 WHERE t.library_id = ?1
             AND t.parent_id IS NULL AND t.kind = 'artist' AND t.match_key = a.match_key",
            )
            .bind(library)
            .bind(artist)
            .fetch_optional(&state.db)
            .await?
        }
        None => None,
    };
    let taken: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM items WHERE library_id = ? AND coalesce(parent_id, 0) = ?
         AND kind = ? AND match_key = ?)",
    )
    .bind(library)
    .bind(artist_there.unwrap_or(0))
    .bind(&title.kind)
    .bind(&title.match_key)
    .fetch_one(&state.db)
    .await?;
    if taken {
        bail!("it's already in {target_name}");
    }

    let files: Vec<(String, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{FAMILY} SELECT m.path, lf.path FROM media_files m JOIN library_folders lf ON lf.id = m.folder_id
         WHERE m.item_id IN (SELECT id FROM family)"
    )))
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    let plan = plan(state, id, &title.kind, &files, Path::new(&folder.1)).await?;
    for (_, to) in plan.pairs() {
        if state.shares.exists(&to.to_string_lossy()).await {
            bail!("{} is already in {target_name}", show_name(to));
        }
    }
    let mut done = Vec::new();
    for (from, to) in plan.pairs() {
        if let Err(e) = relocate(state, from, to).await {
            // What moved goes back: the title stays whole where it was.
            for (from, to) in done.into_iter().rev() {
                let _ = relocate(state, to, from).await;
            }
            return Err(e);
        }
        done.push((from, to));
    }
    record(
        state,
        id,
        &title,
        library,
        folder.0,
        artist,
        artist_there,
        &plan,
    )
    .await?;
    if let Plan::Folder { from, .. } = &plan {
        remove_empty(state, from.parent(), &files).await;
    }
    Ok(())
}

/// "Old Harbour (1981)", for a refusal.
fn show_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Where the title's files are and where they go: its folder (the deepest holding all of them,
/// a show's above its season folders) when nothing else is in it, else its files with those
/// named after them; under `target` at the same path as under their library folder.
async fn plan(
    state: &AppState,
    id: i64,
    kind: &str,
    files: &[(String, String)],
    target: &Path,
) -> Result<Plan> {
    let Some((_, root)) = files.first() else {
        bail!("it has no files");
    };
    if files.iter().any(|(_, r)| r != root) {
        bail!("its files are in several folders of its library");
    }
    let root = Path::new(root);
    let mut common = Path::new(&files[0].0)
        .parent()
        .context("a file without a folder")?;
    for (path, _) in files {
        while !Path::new(path).starts_with(common) {
            common = common.parent().context("a file outside its library")?;
        }
    }
    if kind == "show"
        && common != root
        && parse::is_season_folder(&show_name(common))
        && let Some(up) = common.parent().filter(|up| *up != root)
    {
        common = up;
    }
    let under = |path: &Path| -> Result<PathBuf> {
        Ok(target.join(
            path.strip_prefix(root)
                .context("a file outside its library folder")?,
        ))
    };
    if common != root && common.starts_with(root) {
        let common_text = common.to_string_lossy();
        let others: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "{FAMILY} SELECT EXISTS (SELECT 1 FROM media_files WHERE item_id NOT IN (SELECT id FROM family)
               AND substr(path, 1, length(?2) + 1) = ?2 || ?3)"
        )))
        .bind(id)
        .bind(common_text.as_ref())
        .bind(separator(&common_text))
        .fetch_one(&state.db)
        .await?;
        if !others {
            return Ok(Plan::Folder {
                from: common.to_path_buf(),
                to: under(common)?,
            });
        }
    }
    // Its files, and those next to them named after them (subtitles, artwork, .nfo).
    let mut pairs = Vec::new();
    for (path, _) in files {
        let path = Path::new(path);
        pairs.push((path.to_path_buf(), under(path)?));
        let dir = path.parent().context("a file without a folder")?;
        let names: Vec<String> = state
            .shares
            .list(&dir.to_string_lossy())
            .await
            .with_context(|| format!("cannot list {}", dir.display()))?
            .into_iter()
            .filter(|(_, meta)| !meta.is_dir)
            .map(|(name, _)| name)
            .collect();
        let own = show_name(path);
        for name in &names {
            if *name != own
                && !parse::is_video(Path::new(name))
                && parse::goes_with(name, parse::stem(path), names.iter().map(String::as_str))
            {
                let side = dir.join(name);
                pairs.push((side.clone(), under(&side)?));
            }
        }
    }
    pairs.sort();
    pairs.dedup();
    Ok(Plan::Files(pairs))
}

/// The separator of paths like `path`: `/` on shares and Unix.
fn separator(path: &str) -> &'static str {
    if share::is_share(path) {
        "/"
    } else {
        std::path::MAIN_SEPARATOR_STR
    }
}

/// Moves a file or folder: renamed in place when it can be, else copied, checked, then removed.
async fn relocate(state: &AppState, from: &Path, to: &Path) -> Result<()> {
    let files = &state.shares;
    let (from_text, to_text) = (from.to_string_lossy(), to.to_string_lossy());
    if let Some(parent) = to.parent() {
        files
            .create_dir_all(&parent.to_string_lossy())
            .await
            .with_context(|| format!("cannot create {}", parent.display()))?;
    }
    match files.rename(&from_text, &to_text).await {
        Ok(()) => return Ok(()),
        Err(e) if e.kind() != ErrorKind::CrossesDevices && e.raw_os_error() != Some(18) => {
            return Err(anyhow!(e).context(format!("cannot move {}", from.display())));
        }
        Err(_) => {}
    }
    // shortcut: from a network share to another place isn't supported; a full solution copies
    // through `Shares::reader` and `Shares::write`, in chunks.
    if share::is_share(&from_text) {
        bail!("files on a network share can only move within that share");
    }
    if let Err(e) = copy_tree(state, from, to).await {
        // Nothing half-copied stays behind.
        let _ = remove_tree(state, to).await;
        return Err(e);
    }
    remove_tree(state, from).await
}

/// Copies a local file or folder to `to` (a local path or a share), checking each size.
async fn copy_tree(state: &AppState, from: &Path, to: &Path) -> Result<()> {
    let meta = tokio::fs::metadata(from)
        .await
        .with_context(|| format!("cannot read {}", from.display()))?;
    let to_text = to.to_string_lossy().into_owned();
    if meta.is_dir() {
        state.shares.create_dir_all(&to_text).await?;
        let mut entries = tokio::fs::read_dir(from).await?;
        while let Some(entry) = entries.next_entry().await? {
            Box::pin(copy_tree(state, &entry.path(), &to.join(entry.file_name()))).await?;
        }
        return Ok(());
    }
    let copied = if share::is_share(&to_text) {
        state.shares.copy_in(from, &to_text).await?
    } else {
        tokio::fs::copy(from, to).await?
    };
    if copied != meta.len() || state.shares.stat(&to_text).await?.size != meta.len() {
        bail!("{} wasn't copied whole", from.display());
    }
    Ok(())
}

async fn remove_tree(state: &AppState, path: &Path) -> Result<()> {
    if tokio::fs::metadata(path).await?.is_dir() {
        tokio::fs::remove_dir_all(path).await?;
    } else {
        state.shares.remove(&path.to_string_lossy()).await?;
    }
    Ok(())
}

/// Points Lithium's records at the moved files, and the title (with all it holds) at `library`.
#[allow(clippy::too_many_arguments)]
async fn record(
    state: &AppState,
    id: i64,
    title: &Title,
    library: i64,
    folder: i64,
    artist: Option<i64>,
    artist_there: Option<i64>,
    plan: &Plan,
) -> Result<()> {
    let mut tx = crate::db::begin_write(&state.db).await?;
    for (from, to) in plan.pairs() {
        let (from, to) = (from.to_string_lossy(), to.to_string_lossy());
        let sep = separator(&from);
        let paths = [
            ("media_files", "path"),
            ("imported_files", "path"),
            ("written_files", "path"),
            ("items", "local_poster"),
            ("items", "local_backdrop"),
            ("items", "local_nfo"),
        ];
        for (table, column) in paths {
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "UPDATE {table} SET {column} = ?2 || substr({column}, length(?1) + 1)
                 WHERE {column} = ?1 OR substr({column}, 1, length(?1) + 1) = ?1 || ?3"
            )))
            .bind(from.as_ref())
            .bind(to.as_ref())
            .bind(sep)
            .execute(&mut *tx)
            .await?;
        }
        for table in ["imported_files", "written_files"] {
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "UPDATE {table} SET library_id = ?2 WHERE path = ?1 OR substr(path, 1, length(?1) + 1) = ?1 || ?3"
            )))
            .bind(to.as_ref())
            .bind(library)
            .bind(sep)
            .execute(&mut *tx)
            .await?;
        }
    }
    // Collections are a library's own.
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "{FAMILY} DELETE FROM collection_items WHERE item_id IN (SELECT id FROM family)
         AND collection_id IN (SELECT id FROM collections WHERE library_id = ?2)"
    )))
    .bind(id)
    .bind(title.library_id)
    .execute(&mut *tx)
    .await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "{FAMILY} UPDATE media_files SET library_id = ?2, folder_id = ?3 WHERE item_id IN (SELECT id FROM family)"
    )))
    .bind(id)
    .bind(library)
    .bind(folder)
    .execute(&mut *tx)
    .await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "{FAMILY} UPDATE items SET library_id = ?2 WHERE id IN (SELECT id FROM family)"
    )))
    .bind(id)
    .bind(library)
    .execute(&mut *tx)
    .await?;
    if let Some(artist) = artist {
        let parent = match artist_there {
            Some(there) => there,
            None => {
                let alone: bool = sqlx::query_scalar(
                    "SELECT NOT EXISTS (SELECT 1 FROM items WHERE parent_id = ? AND id != ?)",
                )
                .bind(artist)
                .bind(id)
                .fetch_one(&mut *tx)
                .await?;
                if alone {
                    // Nothing else of theirs here: the artist moves along.
                    sqlx::query("UPDATE items SET library_id = ? WHERE id = ?")
                        .bind(library)
                        .bind(artist)
                        .execute(&mut *tx)
                        .await?;
                    artist
                } else {
                    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                        "INSERT INTO items (library_id, kind, title, sort_title, match_key, year, added_at,
                           overview, genres, external_ids, metadata_status, poster, backdrop)
                         SELECT ?2, kind, title, sort_title, match_key, year, {NOW},
                           overview, genres, external_ids, metadata_status, poster, backdrop
                         FROM items WHERE id = ?1 RETURNING id"
                    )))
                    .bind(artist)
                    .bind(library)
                    .fetch_one(&mut *tx)
                    .await?
                }
            }
        };
        sqlx::query("UPDATE items SET parent_id = ? WHERE id = ?")
            .bind(parent)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    // A monitored title's new parts land where it is now.
    sqlx::query(
        "UPDATE wanted SET library_id = ?2 WHERE library_id = ?3 AND id IN (
           SELECT w.id FROM wanted w JOIN items i ON i.id = ?1 WHERE w.kind = i.kind
             AND w.provider = CASE i.kind WHEN 'movie' THEN 'tmdb' WHEN 'album' THEN 'musicbrainz' ELSE 'tvmaze' END
             AND w.provider_id = json_extract(i.external_ids, CASE i.kind WHEN 'movie' THEN '$.tmdb'
                 WHEN 'album' THEN '$.musicbrainz' ELSE '$.tvmaze' END))",
    )
    .bind(id)
    .bind(library)
    .bind(title.library_id)
    .execute(&mut *tx)
    .await?;
    // Not new there: it isn't announced again.
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO announced_titles (library_id, key, at)
         SELECT ?2, i.kind || '|' || lower(i.title) || '|' || coalesce(i.year, ''), {NOW} FROM items i WHERE i.id = ?1
         ON CONFLICT DO UPDATE SET at = excluded.at"
    )))
    .bind(id)
    .bind(library)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

/// Removes the folders the move left empty, up to (not including) the library folder.
async fn remove_empty(state: &AppState, mut dir: Option<&Path>, files: &[(String, String)]) {
    let Some((_, root)) = files.first() else {
        return;
    };
    let root = Path::new(root);
    while let Some(here) = dir.filter(|d| *d != root && d.starts_with(root)) {
        let text = here.to_string_lossy();
        match state.shares.list(&text).await {
            Ok(entries) if entries.is_empty() => {
                if state.shares.remove_dir(&text).await.is_err() {
                    return;
                }
            }
            _ => return,
        }
        dir = here.parent();
    }
}
