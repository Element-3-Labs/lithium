//! Library scans: walk folders, diff with the index, import and remove; scheduling and watching.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, UNIX_EPOCH};

use anyhow::{Context, Result};
use notify::{EventKind, RecursiveMode, Watcher};
use serde::Serialize;
use serde_json::json;
use sqlx::{Sqlite, SqlitePool, Transaction};
use tokio::sync::mpsc;
use tokio::time::Instant;
use tracing::{debug, error, info, warn};
use walkdir::WalkDir;

use super::local;
use super::parse::{self, Tags};
use super::{ItemKind, LibraryKind};
use crate::auth::NOW;
use crate::events::EventBus;
use crate::metadata::Agent;

/// Quiet time after the last file change before a library is rescanned.
const DEBOUNCE: Duration = Duration::from_secs(5);
/// Rescan interval, for folders whose changes are not reported (e.g. network shares).
const RESCAN_EVERY: Duration = Duration::from_secs(60 * 60);
/// Files imported per database transaction.
const BATCH: usize = 200;

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize)]
pub struct ScanReport {
    pub added: usize,
    pub updated: usize,
    pub removed: usize,
    /// Media files whose names could not be parsed (e.g. episodes without a marker).
    pub unrecognized: usize,
    /// Folders that could not be read; their files were kept.
    pub error: Option<String>,
}

/// A media file found on disk.
struct Found {
    folder_id: i64,
    path: PathBuf,
    rel: PathBuf,
    size: i64,
    modified: i64,
}

/// One level of an item chain, root first (e.g. show → season → episode).
struct Node {
    kind: ItemKind,
    title: String,
    key: String,
    year: Option<i64>,
    index: Option<i64>,
}

/// While alive, no scan of the library runs; dropping it scans once.
pub struct ScanHold {
    scanner: Arc<Scanner>,
    library_id: i64,
}

impl Drop for ScanHold {
    fn drop(&mut self) {
        self.scanner
            .jobs
            .lock()
            .expect("jobs lock")
            .remove(&self.library_id);
        self.scanner.request(self.library_id);
    }
}

/// Runs scans (one at a time per library) and watches library folders.
pub struct Scanner {
    db: SqlitePool,
    events: EventBus,
    metadata: Arc<Agent>,
    /// Libraries being scanned → whether another scan was requested meanwhile.
    jobs: Mutex<HashMap<i64, bool>>,
    watchers: Mutex<Vec<notify::RecommendedWatcher>>,
    changes_tx: mpsc::UnboundedSender<i64>,
    changes_rx: Mutex<Option<mpsc::UnboundedReceiver<i64>>>,
}

impl Scanner {
    pub fn new(db: SqlitePool, events: EventBus, metadata: Arc<Agent>) -> Arc<Self> {
        let (changes_tx, changes_rx) = mpsc::unbounded_channel();
        Arc::new(Self {
            db,
            events,
            metadata,
            jobs: Mutex::default(),
            watchers: Mutex::default(),
            changes_tx,
            changes_rx: Mutex::new(Some(changes_rx)),
        })
    }

    pub fn is_scanning(&self, library_id: i64) -> bool {
        self.jobs
            .lock()
            .expect("jobs lock")
            .contains_key(&library_id)
    }

    /// Scans `library_id` soon. During a running scan, schedules exactly one more.
    pub fn request(self: &Arc<Self>, library_id: i64) {
        let mut jobs = self.jobs.lock().expect("jobs lock");
        if let Some(rerun) = jobs.get_mut(&library_id) {
            *rerun = true;
            return;
        }
        jobs.insert(library_id, false);
        let this = Arc::clone(self);
        tokio::spawn(async move {
            loop {
                if let Err(e) = this.scan(library_id).await {
                    error!(library_id, error = format!("{e:#}"), "library scan failed");
                }
                let mut jobs = this.jobs.lock().expect("jobs lock");
                if jobs.get(&library_id) == Some(&true) {
                    jobs.insert(library_id, false);
                } else {
                    jobs.remove(&library_id);
                    return;
                }
            }
        });
    }

    /// Keeps scans of `library_id` from running until the hold is dropped (after a running scan
    /// ends). Requests meanwhile are deferred to one scan when the hold ends.
    pub async fn hold(self: &Arc<Self>, library_id: i64) -> ScanHold {
        loop {
            {
                let mut jobs = self.jobs.lock().expect("jobs lock");
                if let std::collections::hash_map::Entry::Vacant(slot) = jobs.entry(library_id) {
                    slot.insert(false);
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        ScanHold {
            scanner: Arc::clone(self),
            library_id,
        }
    }

    /// Waits until no scan of `library_id` is running or scheduled.
    pub async fn wait_idle(&self, library_id: i64) {
        while self.is_scanning(library_id) {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }

    /// Background work: scan everything now, watch folders, rescan every hour.
    pub async fn start(self: &Arc<Self>) -> Result<()> {
        let ids: Vec<i64> = sqlx::query_scalar("SELECT id FROM libraries")
            .fetch_all(&self.db)
            .await?;
        for id in &ids {
            self.request(*id);
        }
        self.refresh_watchers().await?;

        let changes = self.changes_rx.lock().expect("rx lock").take();
        if let Some(changes) = changes {
            tokio::spawn(debounce_changes(Arc::clone(self), changes));
        }
        let this = Arc::clone(self);
        tokio::spawn(async move {
            let mut timer = tokio::time::interval_at(Instant::now() + RESCAN_EVERY, RESCAN_EVERY);
            loop {
                timer.tick().await;
                match sqlx::query_scalar::<_, i64>("SELECT id FROM libraries")
                    .fetch_all(&this.db)
                    .await
                {
                    Ok(ids) => ids.into_iter().for_each(|id| this.request(id)),
                    Err(e) => error!(error = %e, "periodic rescan failed"),
                }
            }
        });
        Ok(())
    }

    /// Re-creates filesystem watchers for every library folder.
    pub async fn refresh_watchers(&self) -> Result<()> {
        let folders: Vec<(i64, String)> =
            sqlx::query_as("SELECT library_id, path FROM library_folders")
                .fetch_all(&self.db)
                .await?;
        let mut watchers = Vec::with_capacity(folders.len());
        for (library_id, path) in folders {
            let tx = self.changes_tx.clone();
            let handler = move |event: notify::Result<notify::Event>| {
                if event.is_ok_and(|e| !matches!(e.kind, EventKind::Access(_))) {
                    let _ = tx.send(library_id);
                }
            };
            let watched = notify::recommended_watcher(handler).and_then(|mut w| {
                w.watch(Path::new(&path), RecursiveMode::Recursive)
                    .map(|()| w)
            });
            match watched {
                Ok(watcher) => watchers.push(watcher),
                Err(e) => {
                    warn!(path, error = %e, "cannot watch folder; relying on periodic rescans")
                }
            }
        }
        *self.watchers.lock().expect("watchers lock") = watchers;
        Ok(())
    }

    /// Scans one library now and records the result.
    pub async fn scan(&self, library_id: i64) -> Result<ScanReport> {
        let kind: Option<LibraryKind> =
            sqlx::query_scalar("SELECT kind FROM libraries WHERE id = ?")
                .bind(library_id)
                .fetch_optional(&self.db)
                .await?;
        let Some(kind) = kind else {
            return Ok(ScanReport::default());
        };

        self.events.publish(
            "library.scan",
            json!({ "library_id": library_id, "state": "started" }),
        );
        let started = std::time::Instant::now();
        self.metadata.set_scanning(library_id, true);
        let scanned = self.scan_library(library_id, kind).await;
        self.metadata.set_scanning(library_id, false);
        match scanned {
            Ok(report) => {
                sqlx::query(&format!(
                    "UPDATE libraries SET last_scan_at = {NOW}, last_scan_error = ? WHERE id = ?"
                ))
                .bind(&report.error)
                .bind(library_id)
                .execute(&self.db)
                .await?;
                info!(
                    library_id,
                    ?report,
                    elapsed_ms = started.elapsed().as_millis() as u64,
                    "library scanned"
                );
                let mut data = serde_json::to_value(&report)?;
                data["library_id"] = json!(library_id);
                data["state"] = json!("finished");
                self.events.publish("library.scan", data);
                // Always: unfinished metadata (e.g. cut short by a restart) resumes; the agent
                // returns at once when nothing is pending.
                self.metadata.request();
                Ok(report)
            }
            Err(e) => {
                let message = format!("{e:#}");
                self.events.publish(
                    "library.scan",
                    json!({ "library_id": library_id, "state": "failed", "error": message }),
                );
                Err(e)
            }
        }
    }

    async fn scan_library(&self, library_id: i64, kind: LibraryKind) -> Result<ScanReport> {
        let folders: Vec<(i64, String)> =
            sqlx::query_as("SELECT id, path FROM library_folders WHERE library_id = ?")
                .bind(library_id)
                .fetch_all(&self.db)
                .await?;

        let mut found = Vec::new();
        let mut sidecars: HashMap<PathBuf, Vec<local::SideFile>> = HashMap::new();
        let mut roots = Vec::new();
        let mut readable = HashSet::new();
        let mut skipped_dirs = Vec::new();
        let mut errors = Vec::new();
        for (folder_id, root) in folders {
            roots.push(PathBuf::from(&root));
            let walk_root = root.clone();
            match tokio::task::spawn_blocking(move || walk(&walk_root, kind)).await? {
                Ok((files, side, unreadable)) => {
                    readable.insert(folder_id);
                    skipped_dirs.extend(unreadable);
                    for (path, mtime) in side {
                        let Some(dir) = path.parent() else { continue };
                        let name = path
                            .file_name()
                            .map(|n| n.to_string_lossy().to_lowercase())
                            .unwrap_or_default();
                        sidecars
                            .entry(dir.to_path_buf())
                            .or_default()
                            .push(local::SideFile { name, path, mtime });
                    }
                    found.extend(files.into_iter().map(|(path, size, modified)| Found {
                        folder_id,
                        rel: path.strip_prefix(&root).unwrap_or(&path).to_path_buf(),
                        path,
                        size,
                        modified,
                    }));
                }
                Err(e) => {
                    warn!(folder = root, error = %e, "library folder unavailable; keeping its items");
                    errors.push(format!("folder {root} is unavailable: {e}"));
                }
            }
        }

        let known: Vec<(i64, String, i64, i64, i64)> = sqlx::query_as(
            "SELECT id, path, size, modified_at, folder_id FROM media_files WHERE library_id = ?",
        )
        .bind(library_id)
        .fetch_all(&self.db)
        .await?;
        let known: HashMap<String, (i64, i64, i64, i64)> = known
            .into_iter()
            .map(|(id, path, size, mtime, folder)| (path, (id, size, mtime, folder)))
            .collect();

        let mut report = ScanReport::default();
        let mut seen = HashSet::new();
        let mut work = Vec::new();
        for file in found {
            let path = file.path.to_string_lossy().into_owned();
            match known.get(&path) {
                Some(&(_, size, mtime, _)) if size == file.size && mtime == file.modified => {}
                Some(&(id, ..)) => work.push((Some(id), file)),
                None => work.push((None, file)),
            }
            seen.insert(path);
        }

        // Unchanged files count as processed; new and changed ones are added batch by batch.
        let mut processed = seen.len() - work.len();
        let progress = |processed: usize| {
            self.events.publish(
                "library.scan",
                json!({ "library_id": library_id, "state": "progress", "found": seen.len(), "processed": processed }),
            );
        };
        progress(processed);
        for batch in work.chunks(BATCH) {
            let nodes = chains(kind, batch).await?;
            let mut tx = crate::db::begin_write(&self.db).await?;
            for ((replaces, file), chain) in batch.iter().zip(nodes) {
                if let Some(id) = replaces {
                    sqlx::query("DELETE FROM media_files WHERE id = ?")
                        .bind(id)
                        .execute(&mut *tx)
                        .await?;
                }
                let Some(chain) = chain else {
                    debug!(path = %file.path.display(), "unrecognized media file");
                    report.unrecognized += 1;
                    continue;
                };
                import(&mut tx, library_id, file, &chain).await?;
                if replaces.is_some() {
                    report.updated += 1
                } else {
                    report.added += 1
                }
            }
            tx.commit().await?;
            processed += batch.len();
            progress(processed);
        }

        let mut tx = crate::db::begin_write(&self.db).await?;
        for (path, (id, _, _, folder_id)) in &known {
            let under_skipped = skipped_dirs
                .iter()
                .any(|dir| Path::new(path).starts_with(dir));
            if !seen.contains(path) && readable.contains(folder_id) && !under_skipped {
                sqlx::query("DELETE FROM media_files WHERE id = ?")
                    .bind(id)
                    .execute(&mut *tx)
                    .await?;
                report.removed += 1;
            }
        }
        remove_orphans(&mut tx, library_id).await?;
        tx.commit().await?;

        self.update_local(library_id, &sidecars, &roots).await?;
        report.error = (!errors.is_empty()).then(|| errors.join("; "));
        Ok(report)
    }
}

/// A media file with its item chain: (path, item, kind, parent, parent's number, grandparent,
/// file mtime).
type FileChain = (
    String,
    i64,
    ItemKind,
    Option<i64>,
    Option<i64>,
    Option<i64>,
    i64,
);

/// An item's recorded local files: (id, poster, backdrop, nfo, mtime).
type StoredLocal = (i64, Option<String>, Option<String>, Option<String>, i64);

impl Scanner {
    /// Records the artwork and NFO files next to each item (read-only). A changed NFO makes the
    /// item's metadata pending so it is read again; a changed poster updates the palette.
    async fn update_local(
        &self,
        library_id: i64,
        sidecars: &HashMap<PathBuf, Vec<local::SideFile>>,
        roots: &[PathBuf],
    ) -> Result<()> {
        let listing = |dir: &Path| sidecars.get(dir).map(Vec::as_slice).unwrap_or(&[]);
        // Every media file with its item, the item's parent and grandparent.
        let rows: Vec<FileChain> = sqlx::query_as(
            "SELECT f.path, i.id, i.kind, i.parent_id, p.index_number, p.parent_id, f.modified_at
             FROM media_files f JOIN items i ON i.id = f.item_id LEFT JOIN items p ON p.id = i.parent_id
             WHERE f.library_id = ? ORDER BY f.path",
        )
        .bind(library_id)
        .fetch_all(&self.db)
        .await?;
        let mut movies_per_dir: HashMap<PathBuf, HashSet<i64>> = HashMap::new();
        for (path, id, kind, ..) in &rows {
            if *kind == ItemKind::Movie
                && let Some(dir) = Path::new(path).parent()
            {
                movies_per_dir
                    .entry(dir.to_path_buf())
                    .or_default()
                    .insert(*id);
            }
        }
        // First file (by path) decides; albums remember their first track for embedded art.
        let mut found: HashMap<i64, (local::LocalFiles, Option<(String, i64)>)> = HashMap::new();
        let mut add = |id: i64, files: local::LocalFiles, track: Option<(String, i64)>| {
            found.entry(id).or_insert((files, track));
        };
        for (path, id, kind, parent, season_index, grandparent, mtime) in &rows {
            let file = Path::new(path);
            let Some(dir) = file.parent() else { continue };
            let stem = file
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_default();
            let place = |here, show, own_folder, season| local::Place {
                here,
                show,
                stem: &stem,
                own_folder,
                season,
            };
            match kind {
                ItemKind::Movie | ItemKind::Video => {
                    let own = *kind == ItemKind::Movie
                        && movies_per_dir.get(dir).is_some_and(|m| m.len() == 1);
                    add(
                        *id,
                        local::find(*kind, &place(listing(dir), &[], own, None)),
                        None,
                    );
                }
                ItemKind::Episode => {
                    add(
                        *id,
                        local::find(ItemKind::Episode, &place(listing(dir), &[], false, None)),
                        None,
                    );
                    let in_season = dir
                        .file_name()
                        .is_some_and(|n| parse::is_season_folder(&n.to_string_lossy()));
                    let show_dir = if in_season {
                        dir.parent().unwrap_or(dir)
                    } else {
                        dir
                    };
                    if let Some(season) = parent {
                        let files = local::find(
                            ItemKind::Season,
                            &place(listing(dir), listing(show_dir), in_season, *season_index),
                        );
                        add(*season, files, None);
                    }
                    if let Some(show) = grandparent {
                        let files =
                            local::find(ItemKind::Show, &place(listing(show_dir), &[], true, None));
                        add(*show, files, None);
                    }
                }
                ItemKind::Track => {
                    if let Some(album) = parent {
                        let files =
                            local::find(ItemKind::Album, &place(listing(dir), &[], true, None));
                        add(*album, files, Some((path.clone(), *mtime)));
                    }
                    // The artist folder holds album folders; never a library root itself.
                    if let (Some(artist), Some(artist_dir)) = (grandparent, dir.parent())
                        && !roots.iter().any(|r| r == artist_dir)
                        && roots.iter().any(|r| artist_dir.starts_with(r))
                    {
                        let files = local::find(
                            ItemKind::Artist,
                            &place(listing(artist_dir), &[], true, None),
                        );
                        add(*artist, files, None);
                    }
                }
                _ => {}
            }
        }

        let stored: Vec<StoredLocal> = sqlx::query_as(
            "SELECT id, local_poster, local_backdrop, local_nfo, local_mtime FROM items WHERE library_id = ?",
        )
        .bind(library_id)
        .fetch_all(&self.db)
        .await?;
        let text = |p: &Option<PathBuf>| p.as_ref().map(|p| p.to_string_lossy().into_owned());
        for (id, poster, backdrop, nfo, mtime) in stored {
            let (files, track) = found.remove(&id).unwrap_or_default();
            let mut new_poster = text(&files.poster);
            let mut new_mtime = files.mtime;
            // Album without a cover file: the picture embedded in its first track, if any.
            if new_poster.is_none()
                && let Some((track, track_mtime)) = track
            {
                let embedded = format!("embedded:{track}");
                let has_picture =
                    if poster.as_deref() == Some(embedded.as_str()) && mtime == track_mtime {
                        true
                    } else {
                        tokio::task::spawn_blocking(move || {
                            use lofty::prelude::TaggedFileExt;
                            lofty::read_from_path(&track)
                                .is_ok_and(|f| f.tags().iter().any(|t| !t.pictures().is_empty()))
                        })
                        .await?
                    };
                if has_picture {
                    new_poster = Some(embedded);
                    new_mtime = new_mtime.max(track_mtime);
                }
            }
            let (new_backdrop, new_nfo) = (text(&files.backdrop), text(&files.nfo));
            if (&new_poster, &new_backdrop, &new_nfo, new_mtime)
                == (&poster, &backdrop, &nfo, mtime)
            {
                continue;
            }
            // An NFO Lithium wrote is not the owner's information: writing it changes nothing.
            let nfo_changed = match &new_nfo {
                Some(path) => {
                    (new_nfo != nfo || new_mtime != mtime)
                        && !crate::metadata::storage::is_ours(&self.db, path).await
                }
                None => false,
            };
            let colors = match (&new_poster, new_poster != poster) {
                (Some(source), true) if !source.starts_with("embedded:") => {
                    let source = PathBuf::from(source);
                    tokio::task::spawn_blocking(move || {
                        crate::metadata::palette::from_file(&source)
                    })
                    .await?
                    .ok()
                    .and_then(|p| serde_json::to_string(&p).ok())
                }
                _ => None,
            };
            sqlx::query(
                "UPDATE items SET local_poster = ?1, local_backdrop = ?2, local_nfo = ?3, local_mtime = ?4,
                    colors = coalesce(?5, colors),
                    metadata_status = CASE WHEN ?6 AND metadata_status != 'none' THEN 'pending' ELSE metadata_status END,
                    details_status = CASE WHEN ?6 THEN 'pending' ELSE details_status END
                 WHERE id = ?7",
            )
            .bind(&new_poster)
            .bind(&new_backdrop)
            .bind(&new_nfo)
            .bind(new_mtime)
            .bind(colors)
            .bind(nfo_changed)
            .bind(id)
            .execute(&self.db)
            .await?;
        }
        Ok(())
    }
}

/// Media files `(path, size, modified unix seconds)`, artwork and NFO files `(path, modified)`,
/// and unreadable subfolders.
type Walked = (Vec<(PathBuf, i64, i64)>, Vec<(PathBuf, i64)>, Vec<PathBuf>);

/// Collects media files under `root`: (path, size, modified unix seconds), plus unreadable subfolders.
/// Errors when `root` itself is missing or unreadable.
fn walk(root: &str, kind: LibraryKind) -> std::io::Result<Walked> {
    std::fs::read_dir(root)?;
    let mut files = Vec::new();
    let mut sidecars = Vec::new();
    let mut unreadable = Vec::new();
    let entries = WalkDir::new(root)
        .follow_links(true)
        .into_iter()
        .filter_entry(|entry| {
            entry.depth() == 0 || !entry.file_name().to_string_lossy().starts_with('.')
        });
    for entry in entries {
        let entry = match entry {
            Ok(entry) => entry,
            Err(e) => {
                if let Some(path) = e.path() {
                    unreadable.push(path.to_path_buf());
                }
                continue;
            }
        };
        if !entry.file_type().is_file() {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            unreadable.push(entry.path().to_path_buf());
            continue;
        };
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_secs() as i64);
        if parse::is_media(kind, entry.path(), meta.len()) {
            files.push((entry.into_path(), meta.len() as i64, modified));
        } else if local::is_sidecar(entry.path()) {
            sidecars.push((entry.into_path(), modified));
        }
    }
    Ok((files, sidecars, unreadable))
}

/// Item chains for a batch of files (`None` when a file cannot be parsed).
async fn chains(
    kind: LibraryKind,
    batch: &[(Option<i64>, Found)],
) -> Result<Vec<Option<Vec<Node>>>> {
    if kind == LibraryKind::Music {
        let files: Vec<(PathBuf, PathBuf)> = batch
            .iter()
            .map(|(_, f)| (f.path.clone(), f.rel.clone()))
            .collect();
        return tokio::task::spawn_blocking(move || {
            files
                .iter()
                .map(|(path, rel)| Some(music_chain(rel, read_tags(path), path)))
                .collect()
        })
        .await
        .context("tag reading task failed");
    }
    Ok(batch.iter().map(|(_, file)| chain(kind, file)).collect())
}

fn chain(kind: LibraryKind, file: &Found) -> Option<Vec<Node>> {
    let node = |kind, title: String, key: String, year, index| Node {
        kind,
        title,
        key,
        year,
        index,
    };
    match kind {
        LibraryKind::Movies => {
            let movie = parse::parse_movie(&file.rel);
            let key = format!(
                "{}|{}",
                parse::normalize(&movie.title),
                movie.year.unwrap_or(0)
            );
            Some(vec![node(
                ItemKind::Movie,
                movie.title,
                key,
                movie.year,
                None,
            )])
        }
        LibraryKind::Shows => {
            let ep = parse::parse_episode(&file.rel)?;
            let season_title = if ep.season == 0 {
                "Specials".into()
            } else {
                format!("Season {}", ep.season)
            };
            Some(vec![
                node(
                    ItemKind::Show,
                    ep.show.clone(),
                    parse::normalize(&ep.show),
                    None,
                    None,
                ),
                node(
                    ItemKind::Season,
                    season_title,
                    ep.season.to_string(),
                    None,
                    Some(ep.season),
                ),
                node(
                    ItemKind::Episode,
                    format!("Episode {}", ep.episode),
                    ep.episode.to_string(),
                    None,
                    Some(ep.episode),
                ),
            ])
        }
        LibraryKind::Other => {
            let title = parse::parse_video(&file.rel);
            Some(vec![node(
                ItemKind::Video,
                title,
                file.path.to_string_lossy().into_owned(),
                None,
                None,
            )])
        }
        LibraryKind::Music => None, // handled by `music_chain` (needs tags)
    }
}

fn music_chain(rel: &Path, tags: Tags, path: &Path) -> Vec<Node> {
    let track = parse::parse_track(rel, tags);
    vec![
        Node {
            kind: ItemKind::Artist,
            key: parse::normalize(&track.artist),
            title: track.artist,
            year: None,
            index: None,
        },
        Node {
            kind: ItemKind::Album,
            key: parse::normalize(&track.album),
            title: track.album,
            year: track.album_year,
            index: None,
        },
        Node {
            kind: ItemKind::Track,
            title: track.title,
            key: path.to_string_lossy().into_owned(),
            year: None,
            index: track.number,
        },
    ]
}

fn read_tags(path: &Path) -> Tags {
    use lofty::prelude::{Accessor, ItemKey, TaggedFileExt};
    let Ok(file) = lofty::read_from_path(path) else {
        return Tags::default();
    };
    let Some(tag) = file.primary_tag().or_else(|| file.first_tag()) else {
        return Tags::default();
    };
    Tags {
        artist: tag.artist().map(|s| s.to_string()),
        album_artist: tag.get_string(ItemKey::AlbumArtist).map(str::to_owned),
        album: tag.album().map(|s| s.to_string()),
        title: tag.title().map(|s| s.to_string()),
        track: tag.track().map(i64::from),
        year: tag.date().map(|d| i64::from(d.year)),
    }
}

/// Finds or creates each node of the chain, then records the file on the leaf.
async fn import(
    tx: &mut Transaction<'_, Sqlite>,
    library_id: i64,
    file: &Found,
    chain: &[Node],
) -> Result<()> {
    let mut parent: Option<i64> = None;
    for node in chain {
        let existing: Option<i64> = sqlx::query_scalar(
            "SELECT id FROM items WHERE library_id = ? AND coalesce(parent_id, 0) = coalesce(?, 0)
             AND kind = ? AND match_key = ?",
        )
        .bind(library_id)
        .bind(parent)
        .bind(node.kind)
        .bind(&node.key)
        .fetch_optional(&mut **tx)
        .await?;
        let id = match existing {
            Some(id) => id,
            None => {
                sqlx::query_scalar(&format!(
                    "INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, year, index_number,
                                        metadata_status, added_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, {NOW}) RETURNING id"
                ))
                .bind(library_id)
                .bind(parent)
                .bind(node.kind)
                .bind(&node.title)
                .bind(parse::sort_title(&node.title))
                .bind(&node.key)
                .bind(node.year)
                .bind(node.index)
                .bind(if matches!(node.kind, ItemKind::Track | ItemKind::Video) { "none" } else { "pending" })
                .fetch_one(&mut **tx)
                .await?
            }
        };
        parent = Some(id);
    }
    sqlx::query(&format!(
        "INSERT INTO media_files (item_id, library_id, folder_id, path, size, modified_at, added_at)
         VALUES (?, ?, ?, ?, ?, ?, {NOW})"
    ))
    .bind(parent)
    .bind(library_id)
    .bind(file.folder_id)
    .bind(file.path.to_string_lossy())
    .bind(file.size)
    .bind(file.modified)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

/// Deletes items with no files and no children, bottom-up.
async fn remove_orphans(tx: &mut Transaction<'_, Sqlite>, library_id: i64) -> Result<()> {
    loop {
        let deleted = sqlx::query(
            "DELETE FROM items WHERE library_id = ?
             AND NOT EXISTS (SELECT 1 FROM media_files f WHERE f.item_id = items.id)
             AND NOT EXISTS (SELECT 1 FROM items c WHERE c.parent_id = items.id)",
        )
        .bind(library_id)
        .execute(&mut **tx)
        .await?;
        if deleted.rows_affected() == 0 {
            return Ok(());
        }
    }
}

/// Requests a scan once a library's folders have been quiet for [`DEBOUNCE`].
async fn debounce_changes(scanner: Arc<Scanner>, mut changes: mpsc::UnboundedReceiver<i64>) {
    let mut due: HashMap<i64, Instant> = HashMap::new();
    loop {
        let next = due.values().min().copied();
        tokio::select! {
            change = changes.recv() => match change {
                Some(library_id) => { due.insert(library_id, Instant::now() + DEBOUNCE); }
                None => return,
            },
            () = async { tokio::time::sleep_until(next.unwrap_or_else(Instant::now)).await }, if next.is_some() => {
                let now = Instant::now();
                due.retain(|library_id, at| {
                    let ready = *at <= now;
                    if ready {
                        scanner.request(*library_id);
                    }
                    !ready
                });
            }
        }
    }
}
