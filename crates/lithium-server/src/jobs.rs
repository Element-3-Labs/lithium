//! What the server does in the background, for admins: every job running or waiting, what it
//! works on, how much is left and how long, the runs of the last day, and the controls a job
//! takes (cancel, pause). Workers report here; the registry only keeps state in memory.

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::SqlitePool;
use tokio::sync::watch;
use utoipa::ToSchema;

use crate::events::EventBus;
use crate::metadata::{set_setting, setting};

/// How long finished runs are listed.
const KEEP_FINISHED: Duration = Duration::from_secs(24 * 3600);
/// A running job that hasn't said anything for this long is shown as stalled.
const STALLED: Duration = Duration::from_secs(600);
/// Live updates at most this often (start, wait and finish are sent at once).
const EVENT_EVERY: Duration = Duration::from_secs(1);
/// A run that ended with items left and starts again within this keeps its pace: work fed one
/// item at a time (an AI run's answers) ends and starts a run per item.
const PACE_KEPT: Duration = Duration::from_secs(600);

/// What a job can be asked to do.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Control {
    /// Drop what it has queued; the item under way finishes.
    Cancel,
    /// Stop before its next item until resumed.
    Pause,
}

/// A job as listed.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct Job {
    pub id: String,
    pub name: String,
    /// `running`, `waiting` (behind `behind`), `paused` or `stalled`.
    pub state: String,
    /// The job it waits for, by name.
    pub behind: Option<String>,
    /// What it works on now ("Muse — Origin of Symmetry").
    pub current: Option<String>,
    /// Items left.
    pub left: i64,
    /// Items done in this run.
    pub done: i64,
    /// Seconds left at the pace of this run; none until something got done.
    pub eta_seconds: Option<i64>,
    /// When this run started (Unix seconds).
    pub started_at: i64,
    pub controls: Vec<Control>,
    /// Who it's for or who asked for it, by name (a person's offline copy, an AI run they
    /// started); none for the server's own work.
    pub by: Option<String>,
}

/// A run that ended in the last day.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct Finished {
    pub id: String,
    pub name: String,
    /// `done`, `cancelled`, `incomplete` (ended with items left) or `failed`.
    pub outcome: String,
    pub done: i64,
    pub by: Option<String>,
    /// Items left when it ended.
    pub left: i64,
    pub started_at: i64,
    pub ended_at: i64,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct JobList {
    pub jobs: Vec<Job>,
    /// Most recent first.
    pub finished: Vec<Finished>,
    /// What plays now: media analysis waits while anything does.
    pub playing: Vec<crate::analysis::PlayingNow>,
}

struct Live {
    job: Job,
    /// The most items it had left in this run (more queued mid-way raises it).
    total: i64,
    started: Instant,
    heard: Instant,
    paused: bool,
    cancel: bool,
}

/// Where a run that ended with items left stood, for the next one to go on from.
struct Pace {
    total: i64,
    started: Instant,
    started_at: i64,
    ended: Instant,
}

#[derive(Default)]
struct Inner {
    live: BTreeMap<String, Live>,
    /// Who asked for a job not running yet (it shows when it starts).
    asked: BTreeMap<String, String>,
    finished: VecDeque<(Instant, Finished)>,
    sent: Option<Instant>,
    paces: BTreeMap<String, Pace>,
}

/// The jobs an admin may turn off for good: each does without what it would have made.
pub const SWITCHES: [&str; 5] = [
    crate::sonic::JOB,
    crate::markers::JOB,
    crate::loudness::JOB,
    crate::analysis::JOB,
    crate::optimized::JOB,
];
/// The ids turned off, as a JSON list.
const SETTING_OFF: &str = "jobs_off";

/// A job that can be turned off, and whether it's on.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct JobSwitch {
    pub id: String,
    pub enabled: bool,
}

pub struct Jobs {
    /// The jobs turned off.
    off: watch::Sender<BTreeSet<String>>,
    inner: Mutex<Inner>,
    events: EventBus,
}

fn unix_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64)
}

impl Jobs {
    pub fn new(events: EventBus) -> Self {
        Self {
            off: watch::Sender::default(),
            inner: Mutex::default(),
            events,
        }
    }

    /// Takes the saved switches (at startup).
    pub async fn load_switches(&self, db: &SqlitePool) -> anyhow::Result<()> {
        if let Some(saved) = setting(db, SETTING_OFF).await? {
            self.off
                .send_replace(serde_json::from_str(&saved).unwrap_or_default());
        }
        Ok(())
    }

    /// Every job that can be turned off.
    pub fn switches(&self) -> Vec<JobSwitch> {
        let off = self.off.borrow();
        SWITCHES
            .iter()
            .map(|id| JobSwitch {
                id: (*id).to_owned(),
                enabled: !off.contains(*id),
            })
            .collect()
    }

    /// Turns a job on or off, kept across restarts: off, it stops at once (see [`Self::while_on`]).
    pub async fn switch(&self, db: &SqlitePool, to: &JobSwitch) -> anyhow::Result<()> {
        self.off.send_modify(|off| {
            if to.enabled {
                off.remove(&to.id);
            } else {
                off.insert(to.id.clone());
            }
        });
        let off = serde_json::to_string(&*self.off.borrow())?;
        set_setting(db, SETTING_OFF, Some(&off)).await?;
        Ok(())
    }

    /// Runs `pass` of job `id` once the job is on. `None`: it was turned off meanwhile, and `pass`
    /// dropped where it was.
    pub async fn while_on<T>(&self, id: &str, pass: impl Future<Output = T>) -> Option<T> {
        let mut off = self.off.subscribe();
        let _ = off.wait_for(|off| !off.contains(id)).await;
        tokio::select! {
            out = pass => Some(out),
            _ = off.wait_for(|off| off.contains(id)) => {
                self.finish(id, "cancelled");
                None
            }
        }
    }

    fn with<T>(&self, now: bool, f: impl FnOnce(&mut Inner) -> T) -> T {
        let mut inner = self.inner.lock().expect("jobs lock");
        let out = f(&mut inner);
        let due = inner.sent.is_none_or(|at| at.elapsed() >= EVENT_EVERY);
        if now || due {
            inner.sent = Some(Instant::now());
            drop(inner);
            self.events.publish("activity", json!({}));
        }
        out
    }

    /// Job `id` runs with `left` items (it shows as running; a run already under way goes on).
    pub fn start(&self, id: &str, name: &str, left: i64, controls: &[Control]) {
        self.with(true, |inner| {
            let pace = inner
                .paces
                .remove(id)
                .filter(|p| p.ended.elapsed() < PACE_KEPT);
            let live = inner.live.entry(id.to_owned()).or_insert_with(|| Live {
                job: Job {
                    id: id.to_owned(),
                    name: name.to_owned(),
                    state: "running".into(),
                    behind: None,
                    current: None,
                    left,
                    done: 0,
                    eta_seconds: None,
                    started_at: pace.as_ref().map_or_else(unix_now, |p| p.started_at),
                    controls: controls.to_vec(),
                    by: None,
                },
                total: pace.as_ref().map_or(left, |p| p.total),
                started: pace.as_ref().map_or_else(Instant::now, |p| p.started),
                heard: Instant::now(),
                paused: false,
                cancel: false,
            });
            if let Some(by) = inner.asked.remove(id) {
                live.job.by = Some(by);
            }
            live.job.state = if live.paused { "paused" } else { "running" }.into();
            live.job.behind = None;
            live.heard = Instant::now();
            Self::count(live, left, 0.0);
        });
    }

    /// Job `id` has `left` items, waiting behind `behind` (by name).
    pub fn wait(&self, id: &str, name: &str, behind: &str, left: i64, controls: &[Control]) {
        if left <= 0 {
            return;
        }
        // Said again at each check: no event when nothing changed.
        let same = {
            let inner = self.inner.lock().expect("jobs lock");
            inner.live.get(id).is_some_and(|l| {
                l.job.state == if l.paused { "paused" } else { "waiting" }
                    && l.job.behind.as_deref() == Some(behind)
                    && l.job.left == left
            })
        };
        if same {
            return;
        }
        self.start(id, name, left, controls);
        self.with(true, |inner| {
            if let Some(live) = inner.live.get_mut(id) {
                // Paused, it says so: the page then offers Resume.
                if !live.paused {
                    live.job.state = "waiting".into();
                }
                live.job.behind = Some(behind.to_owned());
            }
        });
    }

    /// Job `id` works on `current` with `left` items to go.
    pub fn step(&self, id: &str, current: Option<String>, left: i64) {
        self.step_part(id, current, left, 0.0);
    }

    /// As [`Self::step`], with `part` (0 to 1) of the item under way done: a job of one long item
    /// (a download, a conversion) has a time left too.
    pub fn step_part(&self, id: &str, current: Option<String>, left: i64, part: f64) {
        self.with(false, |inner| {
            if let Some(live) = inner.live.get_mut(id) {
                live.heard = Instant::now();
                if current.is_some() {
                    live.job.current = current;
                }
                Self::count(live, left, part);
            }
        });
    }

    fn count(live: &mut Live, left: i64, part: f64) {
        live.total = live.total.max(left);
        live.job.left = left.max(0);
        live.job.done = live.total - live.job.left;
        let part = if live.job.left > 0 {
            part.clamp(0.0, 1.0)
        } else {
            0.0
        };
        let done = live.job.done as f64 + part;
        let elapsed = live.started.elapsed().as_secs_f64();
        // A pace needs a little time and some work done, as the web's countdowns.
        live.job.eta_seconds = (done > 0.0 && elapsed >= 3.0)
            .then(|| ((live.job.left as f64 - part) / done * elapsed).round() as i64);
    }

    /// Job `id`'s run ended (`done`, `cancelled` or `failed`): it leaves the live list.
    pub fn finish(&self, id: &str, outcome: &str) {
        self.with(true, |inner| {
            let Some(mut live) = inner.live.remove(id) else {
                return;
            };
            let outcome = if live.cancel { "cancelled" } else { outcome };
            // Done: all of it, the last step included.
            if outcome == "done" {
                Self::count(&mut live, 0, 0.0);
            }
            if outcome == "incomplete" && live.job.left > 0 {
                inner.paces.insert(
                    live.job.id.clone(),
                    Pace {
                        total: live.total,
                        started: live.started,
                        started_at: live.job.started_at,
                        ended: Instant::now(),
                    },
                );
            }
            inner.finished.push_front((
                Instant::now(),
                Finished {
                    id: live.job.id,
                    name: live.job.name,
                    outcome: outcome.to_owned(),
                    done: live.job.done,
                    by: live.job.by,
                    left: live.job.left,
                    started_at: live.job.started_at,
                    ended_at: unix_now(),
                },
            ));
            inner
                .finished
                .retain(|(at, _)| at.elapsed() < KEEP_FINISHED);
        });
    }

    /// Who job `id` is for or who asked for it (now, or when it starts).
    pub fn asked_by(&self, id: &str, name: &str) {
        self.with(true, |inner| match inner.live.get_mut(id) {
            Some(live) => live.job.by = Some(name.to_owned()),
            None => {
                inner.asked.insert(id.to_owned(), name.to_owned());
            }
        });
    }

    /// Asks job `id` to stop: true when it runs and takes cancelling.
    pub fn cancel(&self, id: &str) -> bool {
        self.with(true, |inner| {
            inner
                .live
                .get_mut(id)
                .filter(|l| l.job.controls.contains(&Control::Cancel))
                .map(|live| live.cancel = true)
                .is_some()
        })
    }

    /// Whether job `id` was asked to stop (the worker drops its queue and finishes).
    pub fn cancelled(&self, id: &str) -> bool {
        let inner = self.inner.lock().expect("jobs lock");
        inner.live.get(id).is_some_and(|l| l.cancel)
    }

    /// Pauses or resumes job `id`: true when it runs and takes pausing.
    pub fn pause(&self, id: &str, paused: bool) -> bool {
        self.with(true, |inner| {
            inner
                .live
                .get_mut(id)
                .filter(|l| l.job.controls.contains(&Control::Pause))
                .map(|live| {
                    live.paused = paused;
                    // Resumed after a long pause, it isn't stalled.
                    live.heard = Instant::now();
                    live.job.state = match (paused, &live.job.behind) {
                        (true, _) => "paused",
                        (false, Some(_)) => "waiting",
                        (false, None) => "running",
                    }
                    .into();
                })
                .is_some()
        })
    }

    /// Job `id` is paused from the Jobs page.
    pub fn paused(&self, id: &str) -> bool {
        let inner = self.inner.lock().expect("jobs lock");
        inner.live.get(id).is_some_and(|l| l.paused && !l.cancel)
    }

    /// Waits while job `id` is paused (the worker calls it before each item or batch).
    pub async fn hold(&self, id: &str) {
        loop {
            if !self.paused(id) {
                return;
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
    }

    /// Everything running or waiting, then the runs of the last day.
    pub fn list(&self) -> JobList {
        let inner = self.inner.lock().expect("jobs lock");
        let jobs = inner
            .live
            .values()
            .map(|live| {
                let mut job = live.job.clone();
                if job.state == "running" && live.heard.elapsed() >= STALLED {
                    job.state = "stalled".into();
                }
                job
            })
            .collect();
        let finished = inner
            .finished
            .iter()
            .filter(|(at, _)| at.elapsed() < KEEP_FINISHED)
            .map(|(_, f)| f.clone())
            .collect();
        JobList {
            jobs,
            finished,
            playing: Vec::new(),
        }
    }
}

/// Follows the workers that already say what they do in events: library scans (files left)
/// and organizing (files left to move).
pub fn follow(state: crate::AppState) {
    let mut events = state.events.subscribe();
    tokio::spawn(async move {
        loop {
            let message = match events.recv().await {
                Ok(message) => message,
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(tokio::sync::broadcast::error::RecvError::Closed) => return,
            };
            let Ok(event) = serde_json::from_str::<serde_json::Value>(&message) else {
                continue;
            };
            let data = &event["data"];
            let Some(library) = data["library_id"].as_i64() else {
                continue;
            };
            let name = || async {
                sqlx::query_scalar::<_, String>("SELECT name FROM libraries WHERE id = ?")
                    .bind(library)
                    .fetch_optional(&state.db)
                    .await
                    .ok()
                    .flatten()
                    .unwrap_or_else(|| "a library".into())
            };
            match (event["type"].as_str(), data["state"].as_str()) {
                (Some("library.scan"), Some("started")) => {
                    let id = format!("scan:{library}");
                    state
                        .jobs
                        .start(&id, &format!("Scanning {}", name().await), 0, &[]);
                }
                (Some("library.scan"), Some("progress")) => {
                    let id = format!("scan:{library}");
                    let found = data["found"].as_i64().unwrap_or(0);
                    let left = found - data["processed"].as_i64().unwrap_or(0);
                    if state.jobs.list().jobs.iter().all(|j| j.id != id) {
                        state
                            .jobs
                            .start(&id, &format!("Scanning {}", name().await), left, &[]);
                    }
                    state
                        .jobs
                        .step(&id, Some(format!("{found} files found")), left);
                }
                (Some("library.scan"), Some(outcome @ ("finished" | "failed"))) => {
                    let outcome = if outcome == "finished" {
                        "done"
                    } else {
                        "failed"
                    };
                    state.jobs.finish(&format!("scan:{library}"), outcome);
                }
                (Some("organize.progress"), _) => {
                    let id = format!("organize:{library}");
                    let left = data["remaining"].as_i64().unwrap_or(0);
                    if state.jobs.list().jobs.iter().all(|j| j.id != id) {
                        state
                            .jobs
                            .start(&id, &format!("Organizing {}", name().await), left, &[]);
                    }
                    state.jobs.step(&id, None, left);
                }
                (Some("organize.finished"), _) => {
                    state.jobs.finish(&format!("organize:{library}"), "done")
                }
                _ => {}
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_run_counts_down_and_ends_in_the_list() {
        let jobs = Jobs::new(EventBus::default());
        jobs.start("matching", "Matching", 10, &[Control::Cancel]);
        jobs.step("matching", Some("Muse".into()), 6);
        let listed = jobs.list();
        assert_eq!(listed.jobs.len(), 1);
        assert_eq!((listed.jobs[0].left, listed.jobs[0].done), (6, 4));
        assert_eq!(listed.jobs[0].current.as_deref(), Some("Muse"));
        // More queued mid-way raises the total: done stays what was done.
        jobs.step("matching", None, 12);
        assert_eq!(jobs.list().jobs[0].done, 0);
        jobs.finish("matching", "done");
        let listed = jobs.list();
        assert!(listed.jobs.is_empty());
        assert_eq!(listed.finished[0].outcome, "done");
        assert_eq!((listed.finished[0].done, listed.finished[0].left), (12, 0));
    }

    #[test]
    fn a_job_paused_while_it_waits_says_so_until_resumed() {
        let jobs = Jobs::new(EventBus::default());
        let state = || jobs.list().jobs[0].state.clone();
        let wait = || jobs.wait("matching", "Matching", "Details", 3, &[Control::Pause]);
        wait();
        assert_eq!(state(), "waiting");
        assert!(jobs.pause("matching", true));
        assert_eq!(state(), "paused");
        // Told again that it waits, then its turn comes: still paused.
        wait();
        assert_eq!(state(), "paused");
        jobs.start("matching", "Matching", 3, &[Control::Pause]);
        assert_eq!(state(), "paused");
        assert!(jobs.pause("matching", false));
        assert_eq!(state(), "running");
        // Resumed before its turn: it waits again.
        wait();
        jobs.pause("matching", true);
        jobs.pause("matching", false);
        assert_eq!(state(), "waiting");
    }

    /// Job `id`'s run as if it had started `seconds` ago.
    fn started_ago(jobs: &Jobs, id: &str, seconds: u64) {
        let mut inner = jobs.inner.lock().unwrap();
        let live = inner.live.get_mut(id).unwrap();
        live.started = Instant::now() - Duration::from_secs(seconds);
    }

    #[test]
    fn a_run_that_ends_with_items_left_and_starts_again_soon_keeps_its_pace() {
        let jobs = Jobs::new(EventBus::default());
        jobs.start("matching", "Matching", 10, &[]);
        started_ago(&jobs, "matching", 20);
        jobs.step("matching", None, 9);
        jobs.finish("matching", "incomplete");
        // The next item's run: 2 done of 10 in about 20 s, 8 left.
        jobs.start("matching", "Matching", 8, &[]);
        let job = &jobs.list().jobs[0];
        assert_eq!((job.done, job.left), (2, 8));
        assert!(
            (75..=85).contains(&job.eta_seconds.unwrap()),
            "{:?}",
            job.eta_seconds
        );

        // After a run that ended done, the next one starts from nothing.
        jobs.finish("matching", "done");
        jobs.start("matching", "Matching", 5, &[]);
        assert_eq!(
            (jobs.list().jobs[0].done, jobs.list().jobs[0].eta_seconds),
            (0, None)
        );

        // A break longer than the pace is kept for: from nothing too.
        jobs.finish("matching", "incomplete");
        jobs.inner
            .lock()
            .unwrap()
            .paces
            .get_mut("matching")
            .unwrap()
            .ended = Instant::now() - PACE_KEPT;
        jobs.start("matching", "Matching", 5, &[]);
        assert_eq!(jobs.list().jobs[0].eta_seconds, None);
    }

    #[test]
    fn a_job_of_one_item_has_a_time_left_from_how_far_along_it_is() {
        let jobs = Jobs::new(EventBus::default());
        jobs.start("download", "Downloading", 1, &[]);
        started_ago(&jobs, "download", 30);
        jobs.step_part("download", Some("1 of 4 GB".into()), 1, 0.25);
        let job = &jobs.list().jobs[0];
        assert_eq!((job.done, job.left), (0, 1));
        assert!(
            (88..=92).contains(&job.eta_seconds.unwrap()),
            "{:?}",
            job.eta_seconds
        );
    }

    #[test]
    fn a_job_waits_behind_another_then_runs() {
        let jobs = Jobs::new(EventBus::default());
        jobs.wait("details", "Details", "Matching", 900, &[]);
        assert_eq!(jobs.list().jobs[0].state, "waiting");
        assert_eq!(jobs.list().jobs[0].behind.as_deref(), Some("Matching"));
        jobs.start("details", "Details", 900, &[]);
        assert_eq!(jobs.list().jobs[0].state, "running");
        // Nothing left: not listed as waiting.
        jobs.wait("artwork", "Artwork", "Details", 0, &[]);
        assert_eq!(jobs.list().jobs.len(), 1);
    }

    #[test]
    fn who_asked_shows_once_the_job_starts_and_stays_in_the_list() {
        let jobs = Jobs::new(EventBus::default());
        jobs.asked_by("matching", "Edgar");
        assert!(jobs.list().jobs.is_empty(), "not a job yet");
        jobs.start("matching", "Matching", 3, &[]);
        assert_eq!(jobs.list().jobs[0].by.as_deref(), Some("Edgar"));
        jobs.finish("matching", "done");
        assert_eq!(jobs.list().finished[0].by.as_deref(), Some("Edgar"));
        // The server's own next run is no one's.
        jobs.start("matching", "Matching", 3, &[]);
        assert_eq!(jobs.list().jobs[0].by, None);
    }

    #[test]
    fn only_the_controls_a_job_takes_work() {
        let jobs = Jobs::new(EventBus::default());
        jobs.start("scan", "Scan", 5, &[Control::Pause]);
        assert!(!jobs.cancel("scan"));
        assert!(jobs.pause("scan", true));
        assert_eq!(jobs.list().jobs[0].state, "paused");
        assert!(jobs.pause("scan", false));
        assert!(!jobs.cancel("nothing"));
        jobs.start("ai", "AI", 5, &[Control::Cancel]);
        assert!(jobs.cancel("ai"));
        assert!(jobs.cancelled("ai"));
        jobs.finish("ai", "done");
        assert_eq!(jobs.list().finished[0].outcome, "cancelled");
    }
}
