//! Reorganizing a library's files into its naming, on the owner's explicit request.
//!
//! A run is first planned (the preview: nothing on disk changes), then applied: exactly the
//! previewed moves, each checked again (file unchanged, target free), as renames inside the same
//! library folder. Nothing is copied or overwritten. Lithium's records follow the files, so items
//! keep their watched state. Undo is a reverse run, previewed and applied the same way.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use sqlx::types::Json as DbJson;
use tracing::{info, warn};
use utoipa::ToSchema;

use crate::AppState;
use crate::acquire::import::existing_case;
use crate::acquire::naming::{self, Naming};
use crate::acquire::{release, torrents};
use crate::auth::NOW;
use crate::library::parse;
use crate::share::{self, Meta, Shares};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum EntryKind {
    Video,
    /// Subtitles, thumbnails or .nfo named after a video.
    Sidecar,
    /// Artwork and other files of a folder whose videos all move together.
    FolderFile,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum EntryStatus {
    Move,
    InPlace,
    Skipped,
    Done,
    Failed,
}

/// One file of a run.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Entry {
    pub kind: EntryKind,
    pub from: String,
    pub to: String,
    /// The library folder both paths are in.
    pub root: String,
    pub size: u64,
    pub mtime: i64,
    pub status: EntryStatus,
    pub reason: Option<String>,
    /// The movie or show it belongs to, for grouping.
    pub group: String,
}

#[derive(sqlx::FromRow)]
struct FileRow {
    path: String,
    size: i64,
    root: String,
    kind: String,
    title: String,
    year: Option<i64>,
    index_number: Option<i64>,
    external_ids: DbJson<std::collections::BTreeMap<String, String>>,
    status: String,
    season: Option<i64>,
    show_id: Option<i64>,
    show_title: Option<String>,
    show_year: Option<i64>,
    show_ids: Option<DbJson<std::collections::BTreeMap<String, String>>>,
    show_status: Option<String>,
}

fn mtime(meta: &Meta) -> i64 {
    meta.mtime_ns / 1_000_000_000
}

/// Whether two paths are the same file (a case-only rename on a case-insensitive disk; network
/// shares are compared by name, as SMB servers ignore case).
fn same_file(a: &Path, b: &Path) -> bool {
    if share::is_share(&a.to_string_lossy()) {
        return a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase();
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        matches!((std::fs::metadata(a), std::fs::metadata(b)), (Ok(x), Ok(y)) if x.dev() == y.dev() && x.ino() == y.ino())
    }
    #[cfg(not(unix))]
    {
        matches!((a.canonicalize(), b.canonicalize()), (Ok(x), Ok(y)) if x == y)
    }
}

/// Plans moving the library's files into its naming. Changes nothing on disk.
pub async fn plan(state: &AppState, library_id: i64) -> Result<Vec<Entry>> {
    let (kind, movie_template, episode_template): (String, Option<String>, Option<String>) =
        sqlx::query_as("SELECT kind, movie_template, episode_template FROM libraries WHERE id = ?")
            .bind(library_id)
            .fetch_one(&state.db)
            .await?;
    let settings = torrents::settings(&state.db, &state.data_dir).await?;
    let (template, item_kind) = match kind.as_str() {
        "movies" => (movie_template.unwrap_or(settings.movie_template), "movie"),
        "shows" => (
            episode_template.unwrap_or(settings.episode_template),
            "show",
        ),
        _ => anyhow::bail!("only movies and TV libraries can be organized"),
    };
    let rows: Vec<FileRow> = sqlx::query_as(
        "SELECT f.path, f.size, lf.path AS root, i.kind, i.title, i.year, i.index_number, i.external_ids,
                i.metadata_status AS status, s.index_number AS season, sh.id AS show_id, sh.title AS show_title,
                sh.year AS show_year, sh.external_ids AS show_ids, sh.metadata_status AS show_status
         FROM media_files f JOIN library_folders lf ON lf.id = f.folder_id JOIN items i ON i.id = f.item_id
         LEFT JOIN items s ON s.id = i.parent_id AND i.kind = 'episode'
         LEFT JOIN items sh ON sh.id = s.parent_id
         WHERE f.library_id = ? ORDER BY f.path",
    )
    .bind(library_id)
    .fetch_all(&state.db)
    .await?;
    let media: HashSet<PathBuf> = rows.iter().map(|r| PathBuf::from(&r.path)).collect();

    let mut entries: Vec<Entry> = Vec::new();
    // Target paths already given out, case-insensitively.
    let mut taken: HashSet<String> = HashSet::new();
    let files = &state.shares;
    let mut listings: HashMap<PathBuf, Vec<String>> = HashMap::new();

    // Videos, then the files named after them.
    let mut claimed: HashSet<PathBuf> = HashSet::new();
    for row in &rows {
        let from = PathBuf::from(&row.path);
        let root = PathBuf::from(&row.root);
        let (naming, identified, group) = if row.kind == "episode" {
            let title = row.show_title.clone().unwrap_or_default();
            let in_file = release::parse(parse::stem(&from)).episodes;
            let episode = row.index_number.unwrap_or_default();
            let naming = Naming {
                title: title.clone(),
                year: row.show_year,
                season: row.season,
                episodes: if in_file.first() == Some(&episode) {
                    in_file
                } else {
                    vec![episode]
                },
                episode_title: Some(row.title.clone()),
                ids: row.show_ids.clone().map(|i| i.0).unwrap_or_default(),
                ..Naming::default()
            };
            (
                naming,
                row.show_status.as_deref() == Some("matched") && row.season.is_some(),
                title,
            )
        } else {
            let naming = Naming {
                title: row.title.clone(),
                year: row.year,
                ids: row.external_ids.0.clone(),
                ..Naming::default()
            };
            let group = match row.year {
                Some(year) => format!("{} ({year})", row.title),
                None => row.title.clone(),
            };
            (
                naming,
                row.status == "matched" && row.kind == "movie",
                group,
            )
        };
        let naming = naming.with_release(parse::stem(&from));
        let size = row.size.max(0) as u64;
        let modified = files.stat(&row.path).await.map(|m| mtime(&m)).unwrap_or(0);
        let mut entry = Entry {
            kind: EntryKind::Video,
            from: row.path.clone(),
            to: row.path.clone(),
            root: row.root.clone(),
            size,
            mtime: modified,
            status: EntryStatus::InPlace,
            reason: None,
            group,
        };
        if !identified {
            entry.status = EntryStatus::Skipped;
            entry.reason = Some("not identified yet".into());
            entries.push(entry);
            continue;
        }
        let parts = naming::library_parts(&template, &naming, item_kind);
        let (stem, folders) = parts.split_last().expect("a file name");
        let ext = from
            .extension()
            .map(|e| format!(".{}", e.to_string_lossy()))
            .unwrap_or_default();
        let mut dir = root.clone();
        for part in folders {
            dir = existing_case(files, &dir, part).await;
        }
        let to = dir.join(format!("{stem}{ext}"));
        let rel = to
            .strip_prefix(&root)
            .unwrap_or(&to)
            .to_string_lossy()
            .into_owned();
        entry.to = to.to_string_lossy().into_owned();
        if to == from {
            entry.status = EntryStatus::InPlace;
        } else if !naming::recognized(&rel, &naming, item_kind) {
            entry.status = EntryStatus::Skipped;
            entry.reason = Some("Lithium wouldn't recognize it there; check the naming".into());
        } else {
            entry.status = EntryStatus::Move;
            claim(files, &mut entry, &mut taken).await;
        }
        let moving = entry.status == EntryStatus::Move;
        let video_entry = entry.clone();
        entries.push(entry);
        if !moving {
            continue;
        }
        // Files named after the video: "<stem>.en.srt", "<stem>-thumb.jpg", "<stem>.nfo".
        let source_dir = from.parent().unwrap_or(&root).to_path_buf();
        let old_stem = parse::stem(&from).to_owned();
        let file_name = from.file_name().map(|n| n.to_string_lossy().into_owned());
        let names = list(files, &mut listings, &source_dir).await;
        for name in &names {
            let path = source_dir.join(name);
            let rest = parse::after_stem(name, &old_stem).unwrap_or_default();
            // Subtitles are found with any separator after the video's name ("Heat - English.srt").
            let named = rest.starts_with(['.', '-']) || crate::subtitles::is_subtitle(&path);
            if Some(name) == file_name.as_ref()
                || !named
                || (parse::is_video(&path) && !parse::is_trailer(&path))
                || !parse::goes_with(name, &old_stem, names.iter().map(String::as_str))
                || media.contains(&path)
                || claimed.contains(&path)
            {
                continue;
            }
            let meta = files.stat(&path.to_string_lossy()).await.ok();
            let mut sidecar = Entry {
                kind: EntryKind::Sidecar,
                from: path.to_string_lossy().into_owned(),
                to: dir
                    .join(format!("{stem}{rest}"))
                    .to_string_lossy()
                    .into_owned(),
                root: video_entry.root.clone(),
                size: meta.as_ref().map_or(0, |m| m.size),
                mtime: meta.as_ref().map_or(0, mtime),
                status: EntryStatus::Move,
                reason: None,
                group: video_entry.group.clone(),
            };
            claim(files, &mut sidecar, &mut taken).await;
            claimed.insert(path);
            entries.push(sidecar);
        }
    }

    // Folder files follow when every video in their folder moves to the same new folder. A show's
    // own folder (above its season folders) follows the show's new folder.
    let mut moves: HashMap<PathBuf, (PathBuf, String, String)> = HashMap::new();
    let mut blocked: HashSet<PathBuf> = HashSet::new();
    let show_of: HashMap<&str, i64> = rows
        .iter()
        .filter_map(|r| Some((r.path.as_str(), r.show_id?)))
        .collect();
    let mut homes: HashMap<i64, (HashSet<PathBuf>, HashSet<PathBuf>, String, String)> =
        HashMap::new();
    for entry in entries.iter().filter(|e| e.kind == EntryKind::Video) {
        let from = Path::new(&entry.from);
        let to = Path::new(&entry.to);
        let (Some(from_dir), Some(to_dir)) = (from.parent(), to.parent()) else {
            continue;
        };
        let root = Path::new(&entry.root);
        if entry.status == EntryStatus::Move && from_dir != root {
            match moves.get(from_dir) {
                Some((dir, _, _)) if dir != to_dir => {
                    blocked.insert(from_dir.to_path_buf());
                }
                _ => {
                    moves.insert(
                        from_dir.to_path_buf(),
                        (
                            to_dir.to_path_buf(),
                            entry.root.clone(),
                            entry.group.clone(),
                        ),
                    );
                }
            }
        } else {
            blocked.insert(from_dir.to_path_buf());
        }
        if let Some(&show) = show_of.get(entry.from.as_str()) {
            let first = |p: &Path| -> Option<PathBuf> {
                let rel = p.strip_prefix(root).ok()?;
                if rel.components().count() < 3 {
                    return None;
                }
                Some(root.join(rel.components().next()?.as_os_str()))
            };
            let home = homes.entry(show).or_insert_with(|| {
                (
                    HashSet::new(),
                    HashSet::new(),
                    entry.root.clone(),
                    entry.group.clone(),
                )
            });
            if entry.status == EntryStatus::Move
                && let (Some(a), Some(b)) = (first(from), first(to))
            {
                home.0.insert(a);
                home.1.insert(b);
            } else {
                // A file that stays, or isn't in a season folder: the show folder stays too.
                home.0.insert(PathBuf::new());
            }
        }
    }
    let mut folder_moves: Vec<(PathBuf, PathBuf, String, String)> = moves
        .into_iter()
        .filter(|(dir, (to, _, _))| !blocked.contains(dir) && dir != to)
        // Every video directly in the folder is one Lithium moves.
        .filter(|(dir, _)| {
            rows.iter()
                .filter(|r| Path::new(&r.path).parent() == Some(dir.as_path()))
                .all(|r| {
                    entries
                        .iter()
                        .any(|e| e.from == r.path && e.status == EntryStatus::Move)
                })
        })
        .map(|(from, (to, root, group))| (from, to, root, group))
        .collect();
    for (sources, targets, root, group) in homes.into_values() {
        if sources.len() == 1 && targets.len() == 1 {
            let (from, to) = (
                sources.into_iter().next().unwrap(),
                targets.into_iter().next().unwrap(),
            );
            if !from.as_os_str().is_empty() && from != to {
                folder_moves.push((from, to, root, group));
            }
        }
    }
    folder_moves.sort();
    for (from_dir, to_dir, root, group) in folder_moves {
        for name in list(files, &mut listings, &from_dir).await {
            let path = from_dir.join(&name);
            if claimed.contains(&path)
                || media.contains(&path)
                || (parse::is_video(&path) && !parse::is_trailer(&path))
            {
                continue;
            }
            let meta = files.stat(&path.to_string_lossy()).await.ok();
            let mut file = Entry {
                kind: EntryKind::FolderFile,
                from: path.to_string_lossy().into_owned(),
                to: existing_case(files, &to_dir, &name)
                    .await
                    .to_string_lossy()
                    .into_owned(),
                root: root.clone(),
                size: meta.as_ref().map_or(0, |m| m.size),
                mtime: meta.as_ref().map_or(0, mtime),
                status: EntryStatus::Move,
                reason: None,
                group: group.clone(),
            };
            claim(files, &mut file, &mut taken).await;
            claimed.insert(path);
            entries.push(file);
        }
    }
    Ok(entries)
}

/// The files (not folders) in `dir`, by name, listed once per plan.
async fn list(
    files: &Shares,
    listings: &mut HashMap<PathBuf, Vec<String>>,
    dir: &Path,
) -> Vec<String> {
    if let Some(names) = listings.get(dir) {
        return names.clone();
    }
    let mut names: Vec<String> = files
        .list(&dir.to_string_lossy())
        .await
        .into_iter()
        .flatten()
        .filter(|(_, meta)| !meta.is_dir)
        .map(|(name, _)| name)
        .collect();
    names.sort();
    listings.insert(dir.to_path_buf(), names.clone());
    names
}

/// Gives `entry` its target name, unless another entry or an existing file has it.
async fn claim(files: &Shares, entry: &mut Entry, taken: &mut HashSet<String>) {
    if entry.status != EntryStatus::Move {
        return;
    }
    let key = entry.to.to_lowercase();
    let (from, to) = (Path::new(&entry.from), Path::new(&entry.to));
    if taken.contains(&key) {
        entry.status = EntryStatus::Skipped;
        entry.reason = Some("another file gets this name".into());
    } else if files.exists(&entry.to).await && !same_file(from, to) {
        entry.status = EntryStatus::Skipped;
        entry.reason = Some("a file with this name is already there".into());
    } else {
        taken.insert(key);
    }
}

/// Stores a planned run.
pub async fn save_plan(
    state: &AppState,
    library_id: i64,
    entries: &[Entry],
    undo_of: Option<i64>,
) -> Result<i64> {
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO organize_runs (library_id, undo_of, entries, created_at) VALUES (?, ?, ?, {NOW}) RETURNING id"
    )))
    .bind(library_id)
    .bind(undo_of)
    .bind(DbJson(entries))
    .fetch_one(&state.db)
    .await?)
}

/// The reverse of an applied run's moves, as a new plan.
pub fn reverse(entries: &[Entry]) -> Vec<Entry> {
    entries
        .iter()
        .rev()
        .filter(|e| e.status == EntryStatus::Done)
        .map(|e| Entry {
            from: e.to.clone(),
            to: e.from.clone(),
            status: EntryStatus::Move,
            reason: None,
            ..e.clone()
        })
        .collect()
}

async fn save_entries(state: &AppState, run_id: i64, entries: &[Entry]) -> Result<()> {
    sqlx::query("UPDATE organize_runs SET entries = ? WHERE id = ?")
        .bind(DbJson(entries))
        .bind(run_id)
        .execute(&state.db)
        .await?;
    Ok(())
}

/// Points Lithium's records at a moved file.
async fn record_move(state: &AppState, library_id: i64, from: &str, to: &str) -> Result<()> {
    let mut tx = crate::db::begin_write(&state.db).await?;
    sqlx::query("UPDATE media_files SET path = ? WHERE library_id = ? AND path = ?")
        .bind(to)
        .bind(library_id)
        .bind(from)
        .execute(&mut *tx)
        .await?;
    for table in ["imported_files", "written_files"] {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE {table} SET path = ? WHERE path = ?"
        )))
        .bind(to)
        .bind(from)
        .execute(&mut *tx)
        .await?;
    }
    for column in ["local_poster", "local_backdrop", "local_nfo"] {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE items SET {column} = ? WHERE library_id = ? AND {column} = ?"
        )))
        .bind(to)
        .bind(library_id)
        .bind(from)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// Whether a file goes with a video that didn't move (it changed, its new name was taken…): it
/// stays with it.
fn left_behind(entries: &[Entry], file: &Entry) -> bool {
    let from = Path::new(&file.from);
    let (dir, name) = (from.parent(), from.file_name().unwrap_or_default());
    let name = name.to_string_lossy();
    let videos = || entries.iter().filter(|e| e.kind == EntryKind::Video);
    let stays = |e: &Entry| matches!(e.status, EntryStatus::Skipped | EntryStatus::Failed);
    match file.kind {
        EntryKind::Video => false,
        EntryKind::Sidecar => {
            let named: Vec<&Entry> = videos()
                .filter(|e| Path::new(&e.from).parent() == dir)
                .filter(|e| parse::after_stem(&name, parse::stem(Path::new(&e.from))).is_some())
                .collect();
            let longest = named
                .iter()
                .map(|e| parse::stem(Path::new(&e.from)).len())
                .max();
            let mut own = named
                .into_iter()
                .filter(|e| Some(parse::stem(Path::new(&e.from)).len()) == longest)
                .peekable();
            own.peek().is_some() && own.all(stays)
        }
        EntryKind::FolderFile => videos().filter(|e| stays(e)).any(|e| {
            let video = Path::new(&e.from);
            video.parent() == dir
                || (e.group == file.group && dir.is_some_and(|d| video.starts_with(d)))
        }),
    }
}

/// Moves one entry after checking it again. Returns the new status and why.
async fn apply_entry(
    state: &AppState,
    library_id: i64,
    entry: &Entry,
) -> (EntryStatus, Option<String>) {
    let (from, to) = (Path::new(&entry.from), Path::new(&entry.to));
    let files = &state.shares;
    let source = files.stat(&entry.from).await.ok();
    // Resuming: already moved before a restart.
    if source.is_none()
        && let Ok(moved) = files.stat(&entry.to).await
        && moved.size == entry.size
    {
        return match record_move(state, library_id, &entry.from, &entry.to).await {
            Ok(()) => (EntryStatus::Done, None),
            Err(e) => (EntryStatus::Failed, Some(format!("{e:#}"))),
        };
    }
    let Some(source) = source.filter(|m| !m.is_dir) else {
        return (EntryStatus::Skipped, Some("the file is gone".into()));
    };
    if source.size != entry.size || mtime(&source) != entry.mtime {
        return (
            EntryStatus::Skipped,
            Some("changed since the preview".into()),
        );
    }
    if files.exists(&entry.to).await && !same_file(from, to) {
        return (EntryStatus::Skipped, Some("a file is there now".into()));
    }
    if let Some(parent) = to.parent()
        && let Err(e) = files.create_dir_all(&parent.to_string_lossy()).await
    {
        return (
            EntryStatus::Failed,
            Some(format!("cannot create the folder: {e}")),
        );
    }
    if let Err(e) = files.rename(&entry.from, &entry.to).await {
        return (EntryStatus::Failed, Some(format!("cannot move it: {e}")));
    }
    match record_move(state, library_id, &entry.from, &entry.to).await {
        Ok(()) => (EntryStatus::Done, None),
        Err(e) => (
            EntryStatus::Failed,
            Some(format!("moved, but not recorded: {e:#}")),
        ),
    }
}

/// Removes folders left empty by the moves, walking up to (not including) the library folder.
async fn remove_empty(files: &Shares, entries: &[Entry]) {
    let mut dirs: Vec<(PathBuf, PathBuf)> = entries
        .iter()
        .filter(|e| e.status == EntryStatus::Done)
        .filter_map(|e| {
            Some((
                Path::new(&e.from).parent()?.to_path_buf(),
                PathBuf::from(&e.root),
            ))
        })
        .collect();
    dirs.sort_by_key(|(dir, _)| std::cmp::Reverse(dir.components().count()));
    dirs.dedup();
    for (dir, root) in dirs {
        let mut current = dir.as_path();
        while current != root && current.starts_with(&root) {
            // Fails on a folder that isn't empty: only empty folders go.
            if files.remove_dir(&current.to_string_lossy()).await.is_err() {
                break;
            }
            match current.parent() {
                Some(parent) => current = parent,
                None => break,
            }
        }
    }
}

/// Applies a run (marked `applying`) in the background: scans of the library wait meanwhile.
pub fn spawn_apply(state: AppState, run_id: i64) {
    tokio::spawn(async move {
        if let Err(e) = apply(&state, run_id).await {
            warn!(run_id, error = format!("{e:#}"), "organize failed");
            let _ =
                sqlx::query("UPDATE organize_runs SET state = 'failed', error = ? WHERE id = ?")
                    .bind(format!("{e:#}"))
                    .bind(run_id)
                    .execute(&state.db)
                    .await;
        }
    });
}

async fn apply(state: &AppState, run_id: i64) -> Result<()> {
    let (library_id, DbJson(mut entries)): (i64, DbJson<Vec<Entry>>) =
        sqlx::query_as("SELECT library_id, entries FROM organize_runs WHERE id = ?")
            .bind(run_id)
            .fetch_one(&state.db)
            .await
            .context("the run is gone")?;
    let hold = state.scanner.hold(library_id).await;
    let total = entries
        .iter()
        .filter(|e| e.status == EntryStatus::Move)
        .count();
    let mut done = 0;
    // Videos first: the files that go with one move only if it did.
    let mut order: Vec<usize> = (0..entries.len()).collect();
    order.sort_by_key(|&i| entries[i].kind != EntryKind::Video);
    for i in order {
        if entries[i].status != EntryStatus::Move {
            continue;
        }
        let (status, reason) = if left_behind(&entries, &entries[i]) {
            (EntryStatus::Skipped, Some("its video stays here".into()))
        } else {
            apply_entry(state, library_id, &entries[i]).await
        };
        entries[i].status = status;
        entries[i].reason = reason;
        done += 1;
        if done % 10 == 0 || done == total {
            save_entries(state, run_id, &entries).await?;
            state.events.publish(
                "organize.progress",
                serde_json::json!({ "library_id": library_id, "run_id": run_id, "remaining": total - done }),
            );
        }
    }
    remove_empty(&state.shares, &entries).await;
    save_entries(state, run_id, &entries).await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE organize_runs SET state = 'done', applied_at = {NOW} WHERE id = ?"
    )))
    .bind(run_id)
    .execute(&state.db)
    .await?;
    let moved = entries
        .iter()
        .filter(|e| e.status == EntryStatus::Done)
        .count();
    info!(library_id, run_id, moved, "library organized");
    // Dropping the hold rescans the library.
    drop(hold);
    state.events.publish(
        "organize.finished",
        serde_json::json!({ "library_id": library_id, "run_id": run_id }),
    );
    Ok(())
}

/// Continues runs a restart interrupted.
pub async fn resume(state: &AppState) -> Result<()> {
    let runs: Vec<i64> =
        sqlx::query_scalar("SELECT id FROM organize_runs WHERE state = 'applying'")
            .fetch_all(&state.db)
            .await?;
    for run in runs {
        info!(run, "resuming organize");
        spawn_apply(state.clone(), run);
    }
    Ok(())
}
