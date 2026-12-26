//! Library scans: walk folders, diff with the index, import and remove; scheduling and watching.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{Context, Result};
use notify::{EventKind, RecursiveMode, Watcher};
use serde::Serialize;
use serde_json::json;
use sqlx::{Sqlite, SqlitePool, Transaction};
use tokio::sync::mpsc;
use tokio::time::Instant;
use tracing::{debug, error, info, warn};

use super::local;
use super::parse::{self, Tags};
use super::{ItemKind, LibraryKind};
use crate::auth::NOW;
use crate::events::EventBus;
use crate::metadata::Agent;
use crate::share::{self, Shares};

/// Quiet time after the last file change before a library is rescanned.
const DEBOUNCE: Duration = Duration::from_secs(5);
/// How often the scheduler looks for work: offline folders due a retry, and libraries whose
/// optional "check every" interval passed. Libraries are otherwise only scanned on a change on
/// disk, a finished download, "Scan now" or the webhook.
const TICK: Duration = Duration::from_secs(60);
/// How long a library folder may take to answer before it counts as offline.
const PROBE_TIMEOUT: Duration = Duration::from_secs(5);
/// How long listing a local library folder may take before the scan moves on without it (a hung
/// mount). Shares have no such limit: each of their calls has its own deadline, and a walk that
/// outlived a limit would keep running unseen, overlapping the next one.
const WALK_TIMEOUT: Duration = Duration::from_secs(10 * 60);
/// In practice no limit, for share walks.
const SHARE_WALK_TIMEOUT: Duration = Duration::from_secs(24 * 60 * 60);
/// First and longest wait before an offline folder is tried again.
const OFFLINE_RETRY: (Duration, Duration) = (Duration::from_secs(60), Duration::from_secs(60 * 60));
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

/// How much of a library a scan looks at.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Mode {
    /// These folders (and those above them) are listed; the rest is taken as indexed, unchecked.
    Dirs(Vec<PathBuf>),
    /// Every folder's date is checked; only changed folders are listed.
    Quick,
    /// Everything is listed and every file checked, catching files edited in place.
    Deep,
}

impl Mode {
    /// One scan that covers both.
    fn merge(self, other: Mode) -> Mode {
        match (self, other) {
            (Mode::Deep, _) | (_, Mode::Deep) => Mode::Deep,
            (Mode::Quick, _) | (_, Mode::Quick) => Mode::Quick,
            (Mode::Dirs(mut a), Mode::Dirs(b)) => {
                a.extend(b);
                Mode::Dirs(a)
            }
        }
    }
}

/// A change reported on disk: the library, and the folder to look at again (`None`: the watcher
/// lost track, the whole library gets a quick check).
type Change = (i64, Option<PathBuf>);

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

/// While alive, no scan of the library runs; dropping it scans once (`rescan`), or runs the scans
/// requested meanwhile.
pub struct ScanHold {
    scanner: Arc<Scanner>,
    library_id: i64,
    rescan: bool,
}

impl Drop for ScanHold {
    fn drop(&mut self) {
        let pending = self
            .scanner
            .jobs
            .lock()
            .expect("jobs lock")
            .remove(&self.library_id)
            .flatten();
        let mode = match (pending, self.rescan) {
            (Some(pending), true) => pending.merge(Mode::Quick),
            (Some(pending), false) => pending,
            (None, true) => Mode::Quick,
            (None, false) => return,
        };
        self.scanner.request_mode(self.library_id, mode);
    }
}

/// Runs scans (one at a time per library) and watches library folders.
pub struct Scanner {
    db: SqlitePool,
    events: EventBus,
    metadata: Arc<Agent>,
    /// Libraries being scanned → the scan requested meanwhile, if any.
    jobs: Mutex<HashMap<i64, Option<Mode>>>,
    /// Folders with a file-system call still running (a hung share): left alone until it returns,
    /// so blocked threads never pile up.
    busy: Arc<Mutex<HashSet<String>>>,
    /// Offline folders → when to try again, and the wait after that.
    offline: Mutex<HashMap<String, (Instant, Duration)>>,
    /// Libraries whose scan the person sees ("Looking through your folders…"): asked-for and first
    /// scans, and quiet ones once they find something to add.
    shown: Mutex<HashSet<i64>>,
    /// One listing at a time per mounted volume.
    mounts: Mutex<HashMap<u64, Arc<tokio::sync::Mutex<()>>>>,
    watchers: Mutex<Vec<notify::RecommendedWatcher>>,
    /// Change notifications on share folders (SMB CHANGE_NOTIFY), one task per folder.
    share_watches: Mutex<Vec<tokio::task::JoinHandle<()>>>,
    shares: Arc<Shares>,
    changes_tx: mpsc::UnboundedSender<Change>,
    changes_rx: Mutex<Option<mpsc::UnboundedReceiver<Change>>>,
}

impl Scanner {
    pub fn new(
        db: SqlitePool,
        events: EventBus,
        metadata: Arc<Agent>,
        shares: Arc<Shares>,
    ) -> Arc<Self> {
        let (changes_tx, changes_rx) = mpsc::unbounded_channel();
        Arc::new(Self {
            db,
            events,
            metadata,
            jobs: Mutex::default(),
            busy: Arc::default(),
            offline: Mutex::default(),
            shown: Mutex::default(),
            mounts: Mutex::default(),
            watchers: Mutex::default(),
            share_watches: Mutex::default(),
            shares,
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

    /// Whether `library_id` has a scan the person should see: routine checks stay quiet.
    pub fn is_showing(&self, library_id: i64) -> bool {
        self.shown.lock().expect("shown lock").contains(&library_id)
    }

    /// Marks the running scan of `library_id` as seen, telling the clients it started.
    fn show(&self, library_id: i64) {
        if self.shown.lock().expect("shown lock").insert(library_id) {
            self.events.publish(
                "library.scan",
                json!({ "library_id": library_id, "state": "started" }),
            );
        }
    }

    /// Quick-scans `library_id` soon (only folders whose date changed are listed).
    pub fn request(self: &Arc<Self>, library_id: i64) {
        self.request_mode(library_id, Mode::Quick);
    }

    /// Scans `library_id` soon. During a running scan, schedules exactly one more, covering every
    /// request made meanwhile.
    pub fn request_mode(self: &Arc<Self>, library_id: i64, mode: Mode) {
        let mut jobs = self.jobs.lock().expect("jobs lock");
        if let Some(pending) = jobs.get_mut(&library_id) {
            *pending = Some(match pending.take() {
                Some(earlier) => earlier.merge(mode),
                None => mode,
            });
            return;
        }
        jobs.insert(library_id, None);
        let this = Arc::clone(self);
        tokio::spawn(async move {
            let mut mode = mode;
            loop {
                if let Err(e) = this.scan_with(library_id, mode).await {
                    error!(library_id, error = format!("{e:#}"), "library scan failed");
                }
                let mut jobs = this.jobs.lock().expect("jobs lock");
                match jobs.get_mut(&library_id).and_then(Option::take) {
                    Some(next) => mode = next,
                    None => {
                        jobs.remove(&library_id);
                        return;
                    }
                }
            }
        });
    }

    /// Indexes what changed in `dirs` now (e.g. a finished download), without scanning the rest
    /// of the library. Waits for a running scan first.
    pub async fn scan_dirs(
        self: &Arc<Self>,
        library_id: i64,
        dirs: Vec<PathBuf>,
    ) -> Result<ScanReport> {
        let mut hold = self.hold(library_id).await;
        hold.rescan = false;
        self.scan_with(library_id, Mode::Dirs(dirs)).await
    }

    /// Keeps scans of `library_id` from running until the hold is dropped (after a running scan
    /// ends). Requests meanwhile are deferred to one scan when the hold ends.
    pub async fn hold(self: &Arc<Self>, library_id: i64) -> ScanHold {
        loop {
            {
                let mut jobs = self.jobs.lock().expect("jobs lock");
                if let std::collections::hash_map::Entry::Vacant(slot) = jobs.entry(library_id) {
                    slot.insert(None);
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        ScanHold {
            scanner: Arc::clone(self),
            library_id,
            rescan: true,
        }
    }

    /// Waits until no scan of `library_id` is running or scheduled.
    pub async fn wait_idle(&self, library_id: i64) {
        while self.is_scanning(library_id) {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }

    /// Background work: watch folders, scan the libraries never scanned, then every [`TICK`] retry
    /// offline folders that are due and run the optional per-library checks.
    pub async fn start(self: &Arc<Self>) -> Result<()> {
        self.refresh_watchers().await?;
        let changes = self.changes_rx.lock().expect("rx lock").take();
        if let Some(changes) = changes {
            tokio::spawn(debounce_changes(Arc::clone(self), changes));
        }
        let never: Vec<i64> =
            sqlx::query_scalar("SELECT id FROM libraries WHERE last_scan_at IS NULL")
                .fetch_all(&self.db)
                .await?;
        for id in never {
            self.request_mode(id, Mode::Deep);
        }
        let this = Arc::clone(self);
        tokio::spawn(async move {
            let mut timer = tokio::time::interval_at(Instant::now() + TICK, TICK);
            loop {
                timer.tick().await;
                if let Err(e) = this.tick().await {
                    error!(error = format!("{e:#}"), "library scheduler failed");
                }
            }
        });
        Ok(())
    }

    /// One scheduler round: offline folders due a retry are probed (back online, their library
    /// gets a quick check: changes may have been missed), and libraries with a "check every"
    /// interval get a quick check once it passed since their last scan ended.
    async fn tick(self: &Arc<Self>) -> Result<()> {
        let retry: Vec<String> = {
            let now = Instant::now();
            let offline = self.offline.lock().expect("offline lock");
            offline
                .iter()
                .filter(|(_, (at, _))| *at <= now)
                .map(|(root, _)| root.clone())
                .collect()
        };
        for root in retry {
            if self.reach(&root).await.is_some() {
                let libraries: Vec<i64> =
                    sqlx::query_scalar("SELECT library_id FROM library_folders WHERE path = ?")
                        .bind(&root)
                        .fetch_all(&self.db)
                        .await?;
                for id in libraries {
                    self.request(id);
                }
            }
        }
        let due: Vec<(i64, Option<f64>, i64)> = sqlx::query_as(
            "SELECT id, (julianday('now') - julianday(last_scan_at)) * 86400, check_every_minutes
             FROM libraries WHERE check_every_minutes IS NOT NULL AND source = 'folders'",
        )
        .fetch_all(&self.db)
        .await?;
        for (id, age, every) in due {
            if checked_due(age, every) && !self.is_scanning(id) {
                self.request(id);
            }
        }
        Ok(())
    }

    /// Offline folders are tried again at the next scan (someone asked for one).
    pub fn retry_offline(&self) {
        self.offline.lock().expect("offline lock").clear();
    }

    /// Checks that `root` answers, in a blocking thread bounded by [`PROBE_TIMEOUT`]: its volume.
    /// `None` while it is offline, with growing waits between checks.
    async fn reach(&self, root: &str) -> Option<u64> {
        let waiting = self
            .offline
            .lock()
            .expect("offline lock")
            .get(root)
            .is_some_and(|(retry_at, _)| *retry_at > Instant::now());
        if waiting {
            return None;
        }
        if share::is_share(root) {
            // Shares are reached through the server's own connection, bounded by its deadlines.
            let answered = tokio::time::timeout(share::TEST_TIMEOUT, self.shares.stat(root)).await;
            let reached = match answered {
                Ok(Ok(meta)) if meta.is_dir => Some(share_device(root)),
                Ok(Ok(_)) => None,
                Ok(Err(e)) => {
                    warn!(
                        folder = root,
                        reason = share::reason(&e),
                        "share folder unavailable"
                    );
                    None
                }
                Err(_) => None,
            };
            return self.record_reach(root, reached);
        }
        let path = PathBuf::from(root);
        let reached = self
            .blocking(root, PROBE_TIMEOUT, move || -> std::io::Result<u64> {
                let meta = std::fs::metadata(&path)?;
                std::fs::read_dir(&path)?;
                Ok(device(&meta))
            })
            .await
            .and_then(Result::ok);
        self.record_reach(root, reached)
    }

    /// Records whether `root` answered: offline folders wait longer before each new try.
    fn record_reach(&self, root: &str, reached: Option<u64>) -> Option<u64> {
        let mut offline = self.offline.lock().expect("offline lock");
        match reached {
            Some(_) => {
                offline.remove(root);
            }
            None => {
                let wait = offline.get(root).map_or(OFFLINE_RETRY.0, |(_, wait)| {
                    (*wait * 2).min(OFFLINE_RETRY.1)
                });
                offline.insert(root.to_owned(), (Instant::now() + wait, wait));
                warn!(
                    folder = root,
                    retry_in_s = wait.as_secs(),
                    "library folder offline"
                );
            }
        }
        reached
    }

    /// Runs `work` on `root` in a blocking thread, at most one at a time per folder, waiting at
    /// most `limit`. `None` when an earlier call on the folder hasn't returned yet (a hung share),
    /// or when the limit passed (the thread then finishes on its own; the folder stays busy).
    async fn blocking<T: Send + 'static>(
        &self,
        root: &str,
        limit: Duration,
        work: impl FnOnce() -> T + Send + 'static,
    ) -> Option<T> {
        if !self.busy.lock().expect("busy lock").insert(root.to_owned()) {
            return None;
        }
        let busy = Arc::clone(&self.busy);
        let key = root.to_owned();
        let task = tokio::task::spawn_blocking(move || {
            let out = work();
            busy.lock().expect("busy lock").remove(&key);
            out
        });
        tokio::time::timeout(limit, task).await.ok()?.ok()
    }

    /// The lock that keeps listings of one volume one at a time.
    fn mount(&self, device: u64) -> Arc<tokio::sync::Mutex<()>> {
        Arc::clone(
            self.mounts
                .lock()
                .expect("mounts lock")
                .entry(device)
                .or_default(),
        )
    }

    /// Re-creates filesystem watchers for every library folder.
    pub async fn refresh_watchers(&self) -> Result<()> {
        let folders: Vec<(i64, String)> =
            sqlx::query_as("SELECT library_id, path FROM library_folders")
                .fetch_all(&self.db)
                .await?;
        let mut watchers = Vec::with_capacity(folders.len());
        let mut share_watches = self.share_watches.lock().expect("share watches lock");
        share_watches.drain(..).for_each(|task| task.abort());
        for (library_id, path) in folders {
            if share::is_share(&path) {
                share_watches.push(tokio::spawn(watch_share(
                    Arc::clone(&self.shares),
                    path,
                    library_id,
                    self.changes_tx.clone(),
                )));
                continue;
            }
            let tx = self.changes_tx.clone();
            // Events come with the folder's real path (macOS: /private/var/… for /var/…): they're
            // put back under the library folder as it's stored, so targeted scans find them.
            let root = PathBuf::from(&path);
            let real = std::fs::canonicalize(&root).unwrap_or_else(|_| root.clone());
            let handler = move |event: notify::Result<notify::Event>| {
                let Ok(event) = event else { return };
                if matches!(event.kind, EventKind::Access(_)) {
                    return;
                }
                // Each changed entry's folder is listed again (it shows additions, removals and
                // renames); a rescan event without paths falls back to a quick check.
                if event.paths.is_empty() {
                    let _ = tx.send((library_id, None));
                }
                for path in event.paths {
                    let path = path
                        .strip_prefix(&real)
                        .map_or(path.clone(), |rest| root.join(rest));
                    let _ = tx.send((
                        library_id,
                        Some(path.parent().map_or(path.clone(), Path::to_path_buf)),
                    ));
                }
            };
            let watched = notify::recommended_watcher(handler).and_then(|mut w| {
                w.watch(Path::new(&path), RecursiveMode::Recursive)
                    .map(|()| w)
            });
            match watched {
                Ok(watcher) => watchers.push(watcher),
                Err(e) => {
                    warn!(path, error = %e, "cannot watch folder; Scan now, the webhook or a check interval will pick up its changes")
                }
            }
        }
        drop(share_watches);
        *self.watchers.lock().expect("watchers lock") = watchers;
        Ok(())
    }

    /// Deep-scans one library now and records the result.
    pub async fn scan(&self, library_id: i64) -> Result<ScanReport> {
        self.scan_with(library_id, Mode::Deep).await
    }

    /// Scans one library now and records the result.
    pub async fn scan_with(&self, library_id: i64, mode: Mode) -> Result<ScanReport> {
        // Streaming and radio libraries are never scanned: their items have no files, and a scan
        // removes those.
        let kind: Option<LibraryKind> = sqlx::query_scalar(
            "SELECT kind FROM libraries WHERE id = ? AND source = 'folders' AND kind != 'radio'",
        )
        .bind(library_id)
        .fetch_optional(&self.db)
        .await?;
        let Some(kind) = kind else {
            return Ok(ScanReport::default());
        };

        let started = std::time::Instant::now();
        // Items above this id are new from this scan (notifications look them up).
        let before: i64 = sqlx::query_scalar("SELECT coalesce(max(id), 0) FROM items")
            .fetch_one(&self.db)
            .await?;
        self.metadata.set_scanning(library_id, true);
        let deep = mode == Mode::Deep;
        // Deep scans are asked for (Scan now, a new library): seen from the start. Quick and
        // targeted ones stay quiet unless they find files to add (see `scan_library`).
        if deep {
            self.show(library_id);
        }
        let scanned = self.scan_library(library_id, kind, mode).await;
        self.metadata.set_scanning(library_id, false);
        let shown = self.shown.lock().expect("shown lock").remove(&library_id);
        match scanned {
            Ok(report) => {
                // Its first scan is told in one line (notifications).
                let first: bool =
                    sqlx::query_scalar("SELECT last_scan_at IS NULL FROM libraries WHERE id = ?")
                        .bind(library_id)
                        .fetch_one(&self.db)
                        .await?;
                sqlx::query(sqlx::AssertSqlSafe(format!(
                    "UPDATE libraries SET last_scan_at = {NOW}, last_scan_error = ?,
                        last_deep_scan_at = CASE WHEN ? THEN {NOW} ELSE last_deep_scan_at END
                     WHERE id = ?"
                )))
                .bind(&report.error)
                .bind(deep && report.error.is_none())
                .bind(library_id)
                .execute(&self.db)
                .await?;
                info!(
                    library_id,
                    ?report,
                    elapsed_ms = started.elapsed().as_millis() as u64,
                    "library scanned"
                );
                // Entries from the person's other servers about titles just added.
                if report.added > 0
                    && let Err(e) = crate::sync::apply_pending(&self.db).await
                {
                    warn!(error = %e, "applying waiting sync entries failed");
                }
                if report.added > 0 && kind == LibraryKind::Music {
                    crate::linked::music::settle(&self.db, library_id).await?;
                }
                if shown || report.added + report.updated + report.removed > 0 {
                    let mut data = serde_json::to_value(&report)?;
                    data["library_id"] = json!(library_id);
                    data["state"] = json!("finished");
                    data["after_item"] = json!(before);
                    data["first"] = json!(first);
                    self.events.publish("library.scan", data);
                }
                // Always: unfinished metadata (e.g. cut short by a restart) resumes; the agent
                // returns at once when nothing is pending.
                self.metadata.request();
                Ok(report)
            }
            Err(e) => {
                let message = format!("{e:#}");
                if shown {
                    self.events.publish(
                        "library.scan",
                        json!({ "library_id": library_id, "state": "failed", "error": message }),
                    );
                }
                Err(e)
            }
        }
    }

    async fn scan_library(
        &self,
        library_id: i64,
        kind: LibraryKind,
        mode: Mode,
    ) -> Result<ScanReport> {
        let folders: Vec<(i64, String)> =
            sqlx::query_as("SELECT id, path FROM library_folders WHERE library_id = ?")
                .bind(library_id)
                .fetch_all(&self.db)
                .await?;

        let started = std::time::Instant::now();
        let mut found = Vec::new();
        let mut sidecars: HashMap<PathBuf, Vec<local::SideFile>> = HashMap::new();
        let mut roots = Vec::new();
        let mut readable = HashSet::new();
        let mut skipped_dirs = Vec::new();
        let mut unchanged = HashSet::new();
        let mut walked_dirs = Vec::new();
        let mut errors = Vec::new();
        let (mut listed, mut checked) = (0, 0);
        for (folder_id, root) in folders {
            roots.push(PathBuf::from(&root));
            let Some(device) = self.reach(&root).await else {
                errors.push(format!("Offline: can't reach {root}"));
                continue;
            };
            let known = if mode == Mode::Deep {
                HashMap::new()
            } else {
                self.known_dirs(folder_id).await?
            };
            let only = match &mode {
                Mode::Dirs(dirs) => Some(with_parents(Path::new(&root), dirs)),
                _ => None,
            };
            let walk_root = PathBuf::from(&root);
            let mount = self.mount(device);
            let _one_at_a_time = mount.lock().await;
            let fs = share::Blocking::new(&self.shares);
            let limit = if share::is_share(&root) {
                SHARE_WALK_TIMEOUT
            } else {
                WALK_TIMEOUT
            };
            let walked = self
                .blocking(&root, limit, move || {
                    walk(&fs, &walk_root, kind, &known, only.as_ref())
                })
                .await;
            match walked {
                Some(Ok(walked)) => {
                    readable.insert(folder_id);
                    listed += walked.dirs.len() - walked.unchanged.len();
                    checked += walked.checked;
                    skipped_dirs.extend(walked.unreadable);
                    unchanged.extend(walked.unchanged);
                    for (dir, info) in &walked.dirs {
                        let files = info.sidecars.iter().map(|(path, mtime)| local::SideFile {
                            name: path
                                .file_name()
                                .map(|n| n.to_string_lossy().to_lowercase())
                                .unwrap_or_default(),
                            path: path.clone(),
                            mtime: *mtime,
                        });
                        sidecars.entry(dir.clone()).or_default().extend(files);
                    }
                    walked_dirs.push((folder_id, walked.dirs));
                    found.extend(
                        walked
                            .files
                            .into_iter()
                            .map(|(path, size, modified)| Found {
                                folder_id,
                                rel: path.strip_prefix(&root).unwrap_or(&path).to_path_buf(),
                                path,
                                size,
                                modified,
                            }),
                    );
                }
                Some(Err(e)) => {
                    warn!(folder = root, error = %e, "library folder unavailable; keeping its items");
                    errors.push(format!("Offline: can't reach {root} ({e})"));
                }
                None => {
                    warn!(
                        folder = root,
                        "library folder too slow to list; keeping its items"
                    );
                    errors.push(format!(
                        "Offline: can't reach {root} (it stopped answering)"
                    ));
                }
            }
        }
        let walk_ms = started.elapsed().as_millis() as u64;
        // Every folder as the last scan left it: nothing to compare or import.
        if mode != Mode::Deep && listed == 0 && skipped_dirs.is_empty() {
            debug!(
                library_id,
                walk_ms,
                folders_trusted = unchanged.len(),
                "library unchanged"
            );
            return Ok(ScanReport {
                error: (!errors.is_empty()).then(|| errors.join("; ")),
                ..ScanReport::default()
            });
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
        // Files in folders that weren't listed are as indexed.
        let mut seen: HashSet<String> = known
            .keys()
            .filter(|path| {
                Path::new(path)
                    .parent()
                    .is_some_and(|dir| unchanged.contains(dir))
            })
            .cloned()
            .collect();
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
        let diffed = std::time::Instant::now();
        let mut processed = seen.len() - work.len();
        if !work.is_empty() {
            self.show(library_id);
        }
        let progress = |processed: usize| {
            self.events.publish(
                "library.scan",
                json!({ "library_id": library_id, "state": "progress", "found": seen.len(), "processed": processed }),
            );
        };
        // Quiet checks that found nothing to add send nothing; seen scans report from the start.
        if self.is_showing(library_id) {
            progress(processed);
        }
        for batch in work.chunks(BATCH) {
            let nodes = chains(share::Blocking::new(&self.shares), kind, batch).await?;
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
        let merged = super::merge::regroup(&mut tx, library_id).await?;
        if merged > 0 {
            info!(library_id, merged, "merged duplicate shows or artists");
        }
        for (folder_id, dirs) in &walked_dirs {
            store_dirs(&mut tx, *folder_id, dirs).await?;
        }
        tx.commit().await?;

        self.update_local(library_id, &sidecars, &roots).await?;
        report.error = (!errors.is_empty()).then(|| errors.join("; "));
        info!(
            library_id,
            walk_ms,
            import_ms = diffed.elapsed().as_millis() as u64,
            folders_listed = listed,
            folders_trusted = unchanged.len(),
            entries_checked = checked,
            "library scan timings"
        );
        Ok(report)
    }

    /// The folders of a library folder as the last scan saw them.
    async fn known_dirs(&self, folder_id: i64) -> Result<HashMap<PathBuf, Dir>> {
        let rows: Vec<(String, i64, String)> =
            sqlx::query_as("SELECT path, mtime, sidecars FROM scan_dirs WHERE folder_id = ?")
                .bind(folder_id)
                .fetch_all(&self.db)
                .await?;
        Ok(rows
            .into_iter()
            .map(|(path, mtime, sidecars)| {
                let sidecars = serde_json::from_str(&sidecars).unwrap_or_default();
                (PathBuf::from(path), Dir { mtime, sidecars })
            })
            .collect())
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
/// A poster larger than this isn't read for its colours.
const POSTER_MAX_BYTES: u64 = 20 << 20;

/// `(id, poster, backdrop, nfo, mtime, without colors)`.
type StoredLocal = (
    i64,
    Option<String>,
    Option<String>,
    Option<String>,
    i64,
    bool,
);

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
            "SELECT id, local_poster, local_backdrop, local_nfo, local_mtime, colors IS NULL FROM items WHERE library_id = ?",
        )
        .bind(library_id)
        .fetch_all(&self.db)
        .await?;
        let text = |p: &Option<PathBuf>| p.as_ref().map(|p| p.to_string_lossy().into_owned());
        for (id, poster, backdrop, nfo, mtime, no_colors) in stored {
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
                        // Through the share reader too: a library on a NAS has its covers in its files.
                        let fs = crate::share::Blocking::new(&self.shares);
                        tokio::task::spawn_blocking(move || {
                            crate::metadata::images::has_embedded(&fs, std::path::Path::new(&track))
                        })
                        .await?
                    };
                if has_picture {
                    new_poster = Some(embedded);
                    new_mtime = new_mtime.max(track_mtime);
                }
            }
            let (new_backdrop, new_nfo) = (text(&files.backdrop), text(&files.nfo));
            // A poster file without its colours yet (read before they were read from shares): read now.
            let colors_due = no_colors
                && new_poster
                    .as_deref()
                    .is_some_and(|p| !p.starts_with("embedded:"));
            if (&new_poster, &new_backdrop, &new_nfo, new_mtime)
                == (&poster, &backdrop, &nfo, mtime)
                && !colors_due
            {
                continue;
            }
            // An NFO Lithium wrote is not the owner's information: writing it changes nothing.
            let nfo_changed = match &new_nfo {
                Some(path) => {
                    (new_nfo != nfo || new_mtime != mtime)
                        && !crate::metadata::storage::is_ours(&self.db, &self.shares, path).await
                }
                // The owner's NFO was taken away: the providers' information comes back.
                None => match &nfo {
                    Some(path) => {
                        !sqlx::query_scalar::<_, bool>(
                            "SELECT EXISTS (SELECT 1 FROM written_files WHERE path = ?)",
                        )
                        .bind(path)
                        .fetch_one(&self.db)
                        .await?
                    }
                    None => false,
                },
            };
            let colors = match &new_poster {
                Some(source)
                    if (new_poster != poster || new_mtime != mtime || colors_due)
                        && !source.starts_with("embedded:") =>
                {
                    // On a share or a local disk alike.
                    match self.shares.read(source, POSTER_MAX_BYTES).await {
                        Ok(bytes) => tokio::task::spawn_blocking(move || {
                            crate::metadata::palette::from_bytes(&bytes)
                        })
                        .await?
                        .ok()
                        .and_then(|p| serde_json::to_string(&p).ok()),
                        Err(_) => None,
                    }
                }
                _ => None,
            };
            sqlx::query(
                "UPDATE items SET local_poster = ?1, local_backdrop = ?2, local_nfo = ?3, local_mtime = ?4,
                    colors = coalesce(?5, colors),
                    metadata_status = CASE WHEN ?6 AND (metadata_status != 'none' OR kind = 'video') THEN 'pending' ELSE metadata_status END,
                    details_status = CASE WHEN ?6 THEN 'pending' ELSE details_status END,
                    images_pending = CASE WHEN kind != 'episode' AND (?1 IS NOT NULL OR ?2 IS NOT NULL) THEN 1 ELSE images_pending END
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

/// A folder as a scan saw it: its date (nanoseconds) and its artwork and NFO files
/// `(path, modified unix seconds)`.
#[derive(Debug, Clone, Default)]
pub struct Dir {
    mtime: i64,
    sidecars: Vec<(PathBuf, i64)>,
}

/// What a walk found under a library folder.
#[derive(Debug, Default)]
struct Walked {
    /// Media files in listed folders: (path, size, modified unix seconds).
    files: Vec<(PathBuf, i64, i64)>,
    /// Every folder reached, listed or not.
    dirs: HashMap<PathBuf, Dir>,
    /// Folders not listed (unchanged, or outside a targeted scan): their files are as indexed.
    unchanged: HashSet<PathBuf>,
    /// Folders and files that could not be read; their indexed files are kept.
    unreadable: Vec<PathBuf>,
    /// File-system entries looked at (stat calls), for the timings log.
    checked: usize,
}

/// Lists `root`, skipping hidden entries. A folder from `known` whose date didn't change isn't
/// listed for its files: its files are as recorded. Folder dates come from their parent's listing
/// (one round trip for all of a folder's subfolders, not a stat each), so an unchanged folder is
/// only listed when it holds subfolders, to learn their dates. With `only`, known folders outside
/// it aren't even checked (targeted scans). Errors when `root` itself can't be read. Works the
/// same on a local folder and on a share (through `fs`).
fn walk(
    fs: &share::Blocking,
    root: &Path,
    kind: LibraryKind,
    known: &HashMap<PathBuf, Dir>,
    only: Option<&HashSet<PathBuf>>,
) -> std::io::Result<Walked> {
    let root_mtime = fs.stat(root)?.mtime_ns;
    let mut children: HashMap<&Path, Vec<&Path>> = HashMap::new();
    for dir in known.keys() {
        if let Some(parent) = dir.parent() {
            children.entry(parent).or_default().push(dir);
        }
    }
    let mut out = Walked {
        checked: 1,
        ..Walked::default()
    };
    let mut visited = HashSet::new();
    // Folders to look at, with their date when their parent's listing gave it.
    let mut stack = vec![(root.to_path_buf(), Some(root_mtime))];
    while let Some((dir, seen)) = stack.pop() {
        let trusted = only.is_some_and(|only| !only.contains(&dir));
        let mtime = match (known.get(&dir), seen) {
            (Some(info), _) if trusted => info.mtime,
            (_, Some(mtime)) => mtime,
            _ => {
                out.checked += 1;
                match fs.stat(&dir) {
                    Ok(meta) => meta.mtime_ns,
                    Err(_) => {
                        out.unreadable.push(dir);
                        continue;
                    }
                }
            }
        };
        // A folder reached twice (a symlink loop) is looked at once.
        if !visited.insert(identity(&dir)) {
            continue;
        }
        // A folder named by a targeted scan is always listed: a file edited in place (a poster, an
        // NFO) doesn't change its folder's date.
        let named = only.is_some() && !trusted;
        if let Some(info) = known.get(&dir).filter(|info| info.mtime == mtime && !named) {
            out.dirs.insert(dir.clone(), info.clone());
            out.unchanged.insert(dir.clone());
            let Some(kids) = children.get(dir.as_path()) else {
                continue;
            };
            if trusted {
                stack.extend(kids.iter().map(|kid| (kid.to_path_buf(), None)));
                continue;
            }
            // Unchanged, so its subfolders are the known ones; their dates come from one listing.
            out.checked += 1;
            match fs.list(&dir) {
                Ok(entries) => stack.extend(entries.into_iter().filter_map(|(name, meta)| {
                    let meta = meta.ok().filter(|m| m.is_dir && !name.starts_with('.'))?;
                    Some((dir.join(&name), Some(meta.mtime_ns)))
                })),
                Err(_) => out.unreadable.push(dir),
            }
            continue;
        }
        out.checked += 1;
        let Ok(entries) = fs.list(&dir) else {
            out.unreadable.push(dir);
            continue;
        };
        let mut sidecars = Vec::new();
        for (name, meta) in entries {
            if name.starts_with('.') {
                continue;
            }
            let path = dir.join(&name);
            let Ok(meta) = meta else {
                out.unreadable.push(path);
                continue;
            };
            if meta.is_dir {
                stack.push((path, Some(meta.mtime_ns)));
            } else {
                let modified = meta.mtime_ns / 1_000_000_000;
                if parse::is_media(kind, &path, meta.size) {
                    out.files.push((path, meta.size as i64, modified));
                } else if local::is_sidecar(&path) {
                    sidecars.push((path, modified));
                }
            }
        }
        out.dirs.insert(dir, Dir { mtime, sidecars });
    }
    Ok(out)
}

/// What makes a folder the same folder when reached through a link: its volume and inode on a
/// local disk, its path on a share (SMB links aren't followed into loops).
fn identity(dir: &Path) -> String {
    if share::is_share(&dir.to_string_lossy()) {
        return dir.to_string_lossy().into_owned();
    }
    #[cfg(unix)]
    if let Ok(meta) = std::fs::metadata(dir) {
        use std::os::unix::fs::MetadataExt;
        return format!("{}:{}", meta.dev(), meta.ino());
    }
    // shortcut: no inode in stable std off Unix; a link loop there is cut by canonical paths.
    std::fs::canonicalize(dir).map_or_else(
        |_| dir.to_string_lossy().into_owned(),
        |p| p.to_string_lossy().into_owned(),
    )
}

/// A volume number for a share folder, so listings of one share run one at a time.
fn share_device(root: &str) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    share::Addr::parse(root)
        .map(|a| a.root().to_lowercase())
        .hash(&mut hasher);
    hasher.finish() | 1 << 63
}

/// Follows SMB change notifications on a share folder: each batch asks for a quick scan of the
/// library's changed folders (debounced). When the share refuses them or stops, the watch is tried
/// again with growing waits; the optional "check every" interval covers NAS without notifications.
async fn watch_share(
    shares: Arc<Shares>,
    root: String,
    library_id: i64,
    changes: mpsc::UnboundedSender<Change>,
) {
    let mut wait = Duration::from_secs(30);
    loop {
        match shares.watch(&root).await {
            Ok(mut watcher) => {
                wait = Duration::from_secs(30);
                loop {
                    match watcher.next_events().await {
                        Ok(events) if events.is_empty() => {}
                        Ok(events) => {
                            for event in events {
                                // A path relative to the root; its folder is listed again. An
                                // empty name (the server's buffer overflowed): a quick check.
                                let folder = (!event.filename.is_empty()).then(|| {
                                    let path = PathBuf::from(format!("{root}/{}", event.filename));
                                    path.parent().map_or(path.clone(), Path::to_path_buf)
                                });
                                if changes.send((library_id, folder)).is_err() {
                                    return;
                                }
                            }
                        }
                        Err(e) => {
                            debug!(folder = root, error = %e, "share change notifications stopped");
                            break;
                        }
                    }
                }
            }
            Err(e) => {
                debug!(folder = root, error = %e, "share change notifications unavailable; polling")
            }
        }
        tokio::time::sleep(wait).await;
        wait = (wait * 2).min(Duration::from_secs(30 * 60));
    }
}

/// The volume a path is on.
#[cfg(unix)]
fn device(meta: &std::fs::Metadata) -> u64 {
    use std::os::unix::fs::MetadataExt;
    meta.dev()
}

#[cfg(not(unix))]
fn device(_: &std::fs::Metadata) -> u64 {
    0
}

/// Whether a library with the optional "check every `every` minutes" is due a quick check:
/// never scanned, or its last scan ended that long ago (`age` in seconds).
fn checked_due(age: Option<f64>, every: i64) -> bool {
    age.is_none_or(|age| age >= (every.max(1) * 60) as f64)
}

/// `dirs` and the folders between them and `root`, for a targeted scan: listing those finds new
/// subfolders on the way.
fn with_parents(root: &Path, dirs: &[PathBuf]) -> HashSet<PathBuf> {
    let mut out = HashSet::new();
    for dir in dirs.iter().filter(|dir| dir.starts_with(root)) {
        out.extend(
            dir.ancestors()
                .take_while(|a| a.starts_with(root))
                .map(Path::to_path_buf),
        );
    }
    out
}

/// Records the folders a walk reached, replacing what the last scan saw.
async fn store_dirs(
    tx: &mut Transaction<'_, Sqlite>,
    folder_id: i64,
    dirs: &HashMap<PathBuf, Dir>,
) -> Result<()> {
    sqlx::query("DELETE FROM scan_dirs WHERE folder_id = ?")
        .bind(folder_id)
        .execute(&mut **tx)
        .await?;
    for (path, dir) in dirs {
        sqlx::query("INSERT INTO scan_dirs (folder_id, path, mtime, sidecars) VALUES (?, ?, ?, ?)")
            .bind(folder_id)
            .bind(path.to_string_lossy())
            .bind(dir.mtime)
            .bind(serde_json::to_string(&dir.sidecars)?)
            .execute(&mut **tx)
            .await?;
    }
    Ok(())
}

/// Item chains for a batch of files (`None` when a file cannot be parsed).
async fn chains(
    fs: share::Blocking,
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
                .map(|(path, rel)| Some(music_chain(rel, read_tags(&fs, path), path)))
                .collect()
        })
        .await
        .context("tag reading task failed");
    }
    Ok(batch.iter().map(|(_, file)| chain(kind, file)).collect())
}

/// The keys a scan finds file `path` of library folder `root` by, from its top title down.
pub(crate) async fn keys(
    shares: &Arc<Shares>,
    kind: LibraryKind,
    folder_id: i64,
    root: &Path,
    path: &Path,
    meta: &share::Meta,
) -> Result<Option<Vec<String>>> {
    let file = Found {
        folder_id,
        rel: path.strip_prefix(root).unwrap_or(path).to_path_buf(),
        path: path.to_path_buf(),
        size: meta.size as i64,
        modified: meta.mtime_ns / 1_000_000_000,
    };
    let nodes = chains(share::Blocking::new(shares), kind, &[(None, file)]).await?;
    Ok(nodes
        .into_iter()
        .next()
        .flatten()
        .map(|nodes| nodes.into_iter().map(|n| n.key).collect()))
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
                {
                    // "Fargo (2014)" is Fargo, from 2014; the key keeps the year, so two shows of
                    // one name in their own folders stay two.
                    let named = parse::show_title(&ep.show);
                    node(
                        ItemKind::Show,
                        named.title,
                        parse::normalize(&ep.show),
                        named.year,
                        None,
                    )
                },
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
        LibraryKind::Radio => None, // never scanned: stations have no files
    }
}

fn music_chain(rel: &Path, tags: Tags, path: &Path) -> Vec<Node> {
    let track = parse::parse_track(rel, tags);
    vec![
        Node {
            kind: ItemKind::Artist,
            key: parse::artist_key(&track.artist),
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

fn read_tags(fs: &share::Blocking, path: &Path) -> Tags {
    use lofty::prelude::{Accessor, ItemKey, TaggedFileExt};
    let Ok(file) = fs.open(path).and_then(|reader| {
        lofty::probe::Probe::new(std::io::BufReader::new(reader))
            .guess_file_type()
            .map_err(std::io::Error::other)?
            .read()
            .map_err(std::io::Error::other)
    }) else {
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
                sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                    "INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, year, index_number,
                                        metadata_status, added_at, genre_pending)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, {NOW}, ?) RETURNING id"
                )))
                .bind(library_id)
                .bind(parent)
                .bind(node.kind)
                .bind(&node.title)
                .bind(parse::sort_title(&node.title))
                .bind(&node.key)
                .bind(node.year)
                .bind(node.index)
                .bind(if matches!(node.kind, ItemKind::Track | ItemKind::Video) { "none" } else { "pending" })
                // A new track's genre tag is read in the background (`library::genres`).
                .bind(node.kind == ItemKind::Track)
                .fetch_one(&mut **tx)
                .await?
            }
        };
        parent = Some(id);
    }
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO media_files (item_id, library_id, folder_id, path, size, modified_at, added_at)
         VALUES (?, ?, ?, ?, ?, ?, {NOW})"
    )))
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
pub(crate) async fn remove_orphans(
    tx: &mut Transaction<'_, Sqlite>,
    library_id: i64,
) -> Result<()> {
    loop {
        let deleted = sqlx::query(
            "DELETE FROM items WHERE library_id = ?
             AND NOT EXISTS (SELECT 1 FROM media_files f WHERE f.item_id = items.id)
             AND NOT EXISTS (SELECT 1 FROM linked_sources l WHERE l.item_id = items.id)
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
async fn debounce_changes(scanner: Arc<Scanner>, mut changes: mpsc::UnboundedReceiver<Change>) {
    // Library → when to scan, and the folders to list (`None`: a quick check of all of it).
    let mut due: HashMap<i64, (Instant, Option<Vec<PathBuf>>)> = HashMap::new();
    loop {
        let next = due.values().map(|(at, _)| *at).min();
        tokio::select! {
            change = changes.recv() => match change {
                Some((library_id, folder)) => {
                    let (at, folders) = due.entry(library_id).or_insert_with(|| (Instant::now(), Some(Vec::new())));
                    *at = Instant::now() + DEBOUNCE;
                    match (folders.as_mut(), folder) {
                        (Some(list), Some(folder)) => list.push(folder),
                        _ => *folders = None,
                    }
                }
                None => return,
            },
            () = async { tokio::time::sleep_until(next.unwrap_or_else(Instant::now)).await }, if next.is_some() => {
                let now = Instant::now();
                due.retain(|library_id, (at, folders)| {
                    let ready = *at <= now;
                    if ready {
                        let mode = match folders.take() {
                            Some(mut list) => {
                                list.sort();
                                list.dedup();
                                Mode::Dirs(list)
                            }
                            None => Mode::Quick,
                        };
                        scanner.request_mode(*library_id, mode);
                    }
                    !ready
                });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn an_unchanged_tree_is_checked_with_one_listing_per_folder_that_has_subfolders() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("Movies");
        for n in 0..40 {
            let movie = root.join(format!("Movie {n} (2000)"));
            std::fs::create_dir_all(&movie).unwrap();
            std::fs::write(movie.join(format!("Movie {n} (2000).mkv")), vec![0u8; 2048]).unwrap();
        }
        let fs = share::Blocking::local_only().await;
        let first = walk(&fs, &root, LibraryKind::Movies, &HashMap::new(), None).unwrap();
        assert_eq!(first.files.len(), 40);
        let known = first.dirs;

        // Nothing changed: the root's date (a stat) and one listing of it for its subfolders' dates.
        let quick = walk(&fs, &root, LibraryKind::Movies, &known, None).unwrap();
        assert_eq!(quick.unchanged.len(), 41, "every folder trusted");
        assert!(quick.files.is_empty());
        assert_eq!(quick.checked, 2);

        // A file added deep inside: only that folder is listed for its files.
        std::thread::sleep(Duration::from_millis(20));
        std::fs::write(
            root.join("Movie 7 (2000)").join("extra.mkv"),
            vec![0u8; 2048],
        )
        .unwrap();
        let changed = walk(&fs, &root, LibraryKind::Movies, &known, None).unwrap();
        assert_eq!(changed.unchanged.len(), 40);
        assert_eq!(
            changed.files.len(),
            2,
            "the changed folder's files: {:?}",
            changed.files
        );
    }

    #[test]
    fn optional_checks_wait_their_interval() {
        // Nothing else is periodic: only libraries with an interval, once it passed since the end
        // of their last scan.
        assert!(checked_due(None, 15));
        assert!(!checked_due(Some(14.0 * 60.0), 15));
        assert!(checked_due(Some(15.0 * 60.0), 15));
        assert!(
            checked_due(Some(61.0), 0),
            "a zero interval counts as a minute"
        );
    }

    #[test]
    fn merged_requests_cover_both() {
        let dirs = |d: &[&str]| Mode::Dirs(d.iter().map(PathBuf::from).collect());
        assert_eq!(dirs(&["/a"]).merge(dirs(&["/b"])), dirs(&["/a", "/b"]));
        assert_eq!(dirs(&["/a"]).merge(Mode::Quick), Mode::Quick);
        assert_eq!(Mode::Quick.merge(Mode::Deep), Mode::Deep);
    }

    #[test]
    fn targeted_scans_list_the_folders_up_to_the_root() {
        let only = with_parents(
            Path::new("/m"),
            &[
                PathBuf::from("/m/Lost/Season 1"),
                PathBuf::from("/elsewhere"),
            ],
        );
        let expected: HashSet<PathBuf> = ["/m", "/m/Lost", "/m/Lost/Season 1"]
            .map(PathBuf::from)
            .into();
        assert_eq!(only, expected);
    }
}
