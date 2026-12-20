//! The apps open now, for agents: each app (a device session of a local account, with agent
//! control on) reports what it shows on its event connection, and runs the commands sent to it
//! there (`app.command`), answering with `reply`. A person's apps (signed-in devices) see and
//! command that person's other apps only; agents (API tokens) their person's, and with a `full`
//! token of the owner or an admin, those of every local account. Each report goes, as `app.report`,
//! to the person's other apps, so their remote follows it live, and to the event connections of the
//! person's API tokens that may command apps (`control` and up), so a home automation hub follows
//! it too.

use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::oneshot;
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{CurrentUser, Scope};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::events::EventBus;

/// How long a command waits for the app's answer.
const REPLY_TIMEOUT: Duration = Duration::from_secs(10);

struct Live {
    user_id: i64,
    person: String,
    device: String,
    /// The app's last report (see [`AppReport`]).
    report: Value,
    connections: u32,
}

/// What the app says it shows; free-form, kept as sent (at most 32 KiB).
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct AppReport {
    /// The page's path, like `/libraries/home/3`.
    pub page: String,
    /// What's open, like a title's name.
    pub title: Option<String>,
    /// What plays now, like "Sintel" or "Out of It · Brad Sucks".
    pub now_playing: Option<String>,
    /// Whether playback is paused.
    pub paused: Option<bool>,
    /// The actions available for what's open: `{id, label}`.
    #[serde(default)]
    pub actions: Vec<AppAction>,
    /// Device kind: desktop, browser, tv, phone.
    pub platform: Option<String>,
    /// What plays now, for remotes; `null` when nothing does.
    #[serde(default)]
    pub playing: Option<AppPlaying>,
    /// Whether agents may command the app ("Let agents control this app").
    pub agents: Option<bool>,
}

/// What an app plays, as a remote shows it.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct AppPlaying {
    /// The item's reference, as the app plays it.
    #[serde(rename = "ref")]
    pub item: String,
    pub title: String,
    /// "Artist · Album", or the show and episode.
    pub subtitle: Option<String>,
    pub poster: Option<String>,
    pub kind: PlayingKind,
    /// Seconds, as read at `at`.
    pub position: f64,
    /// When `position` was read (epoch ms); the server's own time when the app's is far off.
    pub at: i64,
    pub duration: f64,
    pub paused: bool,
    /// 0 to 1.
    pub volume: f64,
    #[serde(default)]
    pub can: Can,
    /// Music: the queue's items (at most 500) and the current one's index.
    #[serde(default)]
    pub queue: Vec<String>,
    pub index: Option<usize>,
    /// The music queue is shuffled.
    #[serde(default)]
    pub shuffled: bool,
    /// The music queue's repeat: `off`, `all` or `one`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub repeat: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum PlayingKind {
    Video,
    Music,
}

/// The controls that apply to what plays.
#[derive(Debug, Clone, Default, Serialize, Deserialize, ToSchema)]
pub struct Can {
    #[serde(default)]
    pub next: bool,
    #[serde(default)]
    pub previous: bool,
    #[serde(default)]
    pub seek: bool,
}

/// The queue a report may carry.
const QUEUE_MAX: usize = 500;
/// How far an app's clock may be from the server's before its `at` is replaced.
const SKEW_MS: i64 = 5_000;

/// The report as kept: the queue capped, `at` on the server's clock when the app's is off.
fn settle(mut report: AppReport, now_ms: i64) -> AppReport {
    if let Some(playing) = &mut report.playing {
        playing.queue.truncate(QUEUE_MAX);
        if (playing.at - now_ms).abs() > SKEW_MS {
            playing.at = now_ms;
        }
    }
    report
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct AppAction {
    pub id: String,
    pub label: String,
}

/// An app's answer to a command, as it sends it.
#[derive(Debug, Deserialize)]
pub struct Reply {
    pub id: u64,
    pub ok: bool,
    pub message: Option<String>,
    pub report: Option<AppReport>,
}

#[derive(Default)]
pub struct Apps {
    live: Mutex<HashMap<i64, Live>>,
    pending: Mutex<HashMap<u64, (i64, oneshot::Sender<Reply>)>>,
    next: AtomicU64,
    /// Event connections of API tokens following their person's apps: token session to its user
    /// and open connections.
    watchers: Mutex<HashMap<i64, (i64, u32)>>,
}

impl Apps {
    /// Session `session` reports what it shows, on one more connection when `new`.
    pub fn report(
        &self,
        events: &EventBus,
        session: i64,
        user: (i64, String),
        device: String,
        report: AppReport,
        new: bool,
    ) {
        let report = settle(report, now_ms());
        let mut live = self.live.lock().expect("apps lock");
        let entry = live.entry(session).or_insert(Live {
            user_id: user.0,
            person: user.1,
            device: device.clone(),
            report: Value::Null,
            connections: 0,
        });
        entry.device = device;
        entry.report = serde_json::to_value(report).unwrap_or_default();
        if new {
            entry.connections += 1;
        }
        let (report, user) = (entry.report.clone(), entry.user_id);
        self.tell_others(&live, events, session, report);
        if new {
            // It listed the others before it counted among them: what they changed since, it missed.
            for (id, other) in live
                .iter()
                .filter(|(id, a)| a.user_id == user && **id != session)
            {
                let data = json!({ "id": id, "report": other.report });
                events.publish_to(&[session], "app.report", data);
            }
        }
    }

    /// API token `session` of `user` follows that person's apps on one more event connection.
    pub fn watch(&self, session: i64, user: i64) {
        self.watchers
            .lock()
            .expect("apps lock")
            .entry(session)
            .or_insert((user, 0))
            .1 += 1;
    }

    /// One of token `session`'s following connections is gone.
    pub fn unwatch(&self, session: i64) {
        let mut watchers = self.watchers.lock().expect("apps lock");
        if let Some((_, n)) = watchers.get_mut(&session) {
            *n -= 1;
            if *n == 0 {
                watchers.remove(&session);
            }
        }
    }

    /// Sends `app.report` for `session` to its person's other apps and following API tokens.
    fn tell_others(
        &self,
        live: &HashMap<i64, Live>,
        events: &EventBus,
        session: i64,
        report: Value,
    ) {
        let Some(user) = live.get(&session).map(|app| app.user_id) else {
            return;
        };
        let mut others: Vec<i64> = live
            .iter()
            .filter(|(id, app)| app.user_id == user && **id != session)
            .map(|(id, _)| *id)
            .collect();
        others.extend(
            self.watchers
                .lock()
                .expect("apps lock")
                .iter()
                .filter(|(_, (owner, _))| *owner == user)
                .map(|(id, _)| *id),
        );
        if !others.is_empty() {
            events.publish_to(
                &others,
                "app.report",
                json!({ "id": session, "report": report }),
            );
        }
    }

    /// One of session `session`'s reporting connections is gone or turned agent control off.
    pub fn withdraw(&self, events: &EventBus, session: i64) {
        let mut live = self.live.lock().expect("apps lock");
        if let Some(entry) = live.get_mut(&session) {
            entry.connections = entry.connections.saturating_sub(1);
            if entry.connections == 0 {
                self.tell_others(&live, events, session, Value::Null);
                live.remove(&session);
            }
        }
    }

    /// An app answers a command; only the app the command went to may.
    pub fn answer(&self, events: &EventBus, session: i64, reply: Reply) {
        let waiting = {
            let mut pending = self.pending.lock().expect("apps lock");
            match pending.get(&reply.id) {
                Some((to, _)) if *to == session => pending.remove(&reply.id),
                _ => None,
            }
        };
        if let Some(report) = &reply.report {
            let mut live = self.live.lock().expect("apps lock");
            if let Some(entry) = live.get_mut(&session) {
                entry.report =
                    serde_json::to_value(settle(report.clone(), now_ms())).unwrap_or_default();
                let report = entry.report.clone();
                self.tell_others(&live, events, session, report);
            }
        }
        if let Some((_, tx)) = waiting {
            let _ = tx.send(reply);
        }
    }
}

/// An open app.
#[derive(Debug, Serialize, ToSchema)]
pub struct OpenApp {
    /// Pass it to `/apps/{id}/command`.
    pub id: i64,
    pub device: String,
    /// Whose app it is.
    pub person: String,
    pub user_id: i64,
    /// Yours (the person this request acts for).
    pub mine: bool,
    /// The app asking (its own device session).
    pub this_app: bool,
    /// What it shows now, as it last said.
    pub report: Value,
}

/// Agents of the owner and admins may command everyone's apps, with a `full` token. A person's own
/// apps (signed in, no token) reach only that person's other apps.
fn sees_all(current: &CurrentUser) -> bool {
    current.is_admin() && matches!(current.scope, Some(Scope::Full))
}

/// The apps open now that this request may see and command.
#[utoipa::path(operation_id = "list_apps", get, path = "/apps", tag = "playback", responses((status = 200, body = Vec<OpenApp>)))]
pub async fn list(State(state): State<AppState>, current: CurrentUser) -> Json<Vec<OpenApp>> {
    let all = sees_all(&current);
    let live = state.apps.live.lock().expect("apps lock");
    let mut apps: Vec<OpenApp> = live
        .iter()
        .filter(|(_, app)| all || app.user_id == current.user.id)
        .map(|(id, app)| OpenApp {
            id: *id,
            device: app.device.clone(),
            person: app.person.clone(),
            user_id: app.user_id,
            mine: app.user_id == current.user.id,
            this_app: *id == current.session_id,
            report: app.report.clone(),
        })
        .collect();
    apps.sort_by(|a, b| {
        b.mine
            .cmp(&a.mine)
            .then(a.person.cmp(&b.person))
            .then(a.id.cmp(&b.id))
    });
    Json(apps)
}

/// What to make an app do.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum AppCommand {
    /// Open a page of the app, by its path (like `/search?q=sintel`, `/libraries/home/3`).
    Navigate { path: String },
    /// A command in words, as said to the app's voice control: "play Sintel", "shuffle Out of It",
    /// "resume", "mark watched". English or French.
    Say { text: String },
    /// A player control: pause, play, toggle, next, previous, stop, louder, softer, mute; `seek`
    /// (with `position`, seconds), `volume` (with `level`, 0 to 1), `jump` (with `index` in the queue).
    Player {
        command: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        position: Option<f64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        level: Option<f64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        index: Option<u32>,
    },
    /// One of the actions the app listed for what's open (its `id`).
    Action { id: String },
    /// Play these items (references, at most 500) as a queue, from `index`, at `position` seconds.
    Play {
        items: Vec<String>,
        #[serde(default)]
        index: usize,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        position: Option<f64>,
    },
    /// Edit the queue the app reported (indexes count in its report's `queue`): `move` the song at
    /// `index` (whose reference is `refs[0]`, so a changed queue is refused) to `to`; `remove` the
    /// songs `refs`; `clear` what comes after the current one; `shuffle`, `unshuffle`; `repeat`
    /// with `mode` (`off`, `all`, `one`); `next` (play after the current one) or `append` (after
    /// the person's other additions, before the rest of the album or radio) the items `refs` (at
    /// most 500), as `play` takes them.
    Queue {
        action: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        index: Option<u32>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        to: Option<u32>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        refs: Vec<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        mode: Option<String>,
    },
}

const PLAYER: &[&str] = &[
    "pause", "play", "toggle", "next", "previous", "stop", "louder", "softer", "mute", "seek",
    "volume", "jump",
];

/// A position in seconds: finite, from 0.
fn seconds(value: Option<f64>) -> bool {
    value.is_some_and(|s| s.is_finite() && s >= 0.0)
}

impl AppCommand {
    fn validate(&self) -> Result<(), ApiError> {
        let ok = match self {
            Self::Navigate { path } => {
                path.starts_with('/') && !path.starts_with("//") && path.len() <= 500
            }
            Self::Say { text } => (1..=200).contains(&text.trim().chars().count()),
            Self::Player {
                command,
                position,
                level,
                index,
            } => match command.as_str() {
                "seek" => seconds(*position),
                "volume" => level.is_some_and(|l| (0.0..=1.0).contains(&l)),
                "jump" => index.is_some(),
                other => PLAYER.contains(&other),
            },
            Self::Action { id } => (1..=200).contains(&id.len()),
            Self::Play {
                items,
                index,
                position,
            } => {
                (1..=QUEUE_MAX).contains(&items.len())
                    && items.iter().all(|i| (1..=200).contains(&i.len()))
                    && *index < items.len()
                    && (position.is_none() || seconds(*position))
            }
            Self::Queue {
                action,
                index,
                to,
                refs,
                mode,
                ..
            } => {
                let refs_ok =
                    refs.len() <= QUEUE_MAX && refs.iter().all(|r| (1..=200).contains(&r.len()));
                refs_ok
                    && match action.as_str() {
                        "move" => index.is_some() && to.is_some() && refs.len() == 1,
                        "remove" | "next" | "append" => !refs.is_empty(),
                        "clear" | "shuffle" | "unshuffle" => true,
                        "repeat" => matches!(mode.as_deref(), Some("off" | "all" | "one")),
                        _ => false,
                    }
            }
        };
        if ok {
            Ok(())
        } else {
            Err(ApiError::BadRequest(match self {
                Self::Navigate { .. } => "path must be an app path starting with /".into(),
                Self::Say { .. } => "text must be 1 to 200 characters".into(),
                Self::Player { command, .. } => match command.as_str() {
                    "seek" => "seek needs a position in seconds, from 0".into(),
                    "volume" => "volume needs a level from 0 to 1".into(),
                    "jump" => "jump needs an index in the queue".into(),
                    _ => format!("command must be one of: {}", PLAYER.join(", ")),
                },
                Self::Action { .. } => "id must be one of the app's actions".into(),
                Self::Play { .. } => {
                    "play needs 1 to 500 items, an index among them and a position from 0".into()
                }
                Self::Queue { .. } => "queue needs an action (move with index, to and the song's ref; remove, next or append with 1 to 500 refs; clear; shuffle; unshuffle; repeat with mode off, all or one)".into(),
            }))
        }
    }
}

/// How a command went.
#[derive(Debug, Serialize, ToSchema)]
pub struct CommandResult {
    pub ok: bool,
    /// What the app says it did, or why it couldn't.
    pub message: Option<String>,
    /// What it shows now.
    pub report: Option<AppReport>,
}

/// Makes an open app do something, and waits (up to 10 s) for how it went.
#[utoipa::path(operation_id = "command_app", post, path = "/apps/{id}/command", tag = "playback", request_body = AppCommand,
    params(("id" = i64, Path, description = "App id, from /apps")),
    responses((status = 200, body = CommandResult), (status = 400, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem), (status = 504, body = crate::error::Problem)))]
pub async fn command(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<AppCommand>,
) -> Result<Json<CommandResult>, ApiError> {
    body.validate()?;
    let owner = state
        .apps
        .live
        .lock()
        .expect("apps lock")
        .get(&id)
        .map(|app| app.user_id);
    // An app this request may not see is as good as absent.
    match owner {
        Some(user) if user == current.user.id || sees_all(&current) => {}
        _ => return Err(ApiError::NotFound),
    }
    // Who's asking, shown by the app while it obeys: the token's (or device's) name.
    let by: String = sqlx::query_scalar("SELECT name FROM sessions WHERE id = ?")
        .bind(current.session_id)
        .fetch_optional(&state.db)
        .await?
        .unwrap_or_else(|| "An agent".into());

    let request = state.apps.next.fetch_add(1, Ordering::Relaxed) + 1;
    let (tx, rx) = oneshot::channel();
    state
        .apps
        .pending
        .lock()
        .expect("apps lock")
        .insert(request, (id, tx));
    // A person's own app (no token) or an agent: apps refuse agents while "Let agents control" is off.
    let from = if current.scope.is_none() {
        "app"
    } else {
        "agent"
    };
    state.events.publish_to(
        &[id],
        "app.command",
        json!({ "id": request, "command": body, "by": by, "from": from, "person": current.user.display_name }),
    );
    let reply = tokio::time::timeout(REPLY_TIMEOUT, rx).await;
    state
        .apps
        .pending
        .lock()
        .expect("apps lock")
        .remove(&request);
    match reply {
        Ok(Ok(reply)) => Ok(Json(CommandResult {
            ok: reply.ok,
            message: reply.message,
            report: reply.report,
        })),
        _ => Err(ApiError::Rejected(
            StatusCode::GATEWAY_TIMEOUT,
            "the app didn't answer in time".into(),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn report(at: i64, queue: usize) -> AppReport {
        serde_json::from_value(json!({ "page": "/", "playing": {
            "ref": "a", "title": "A", "kind": "music", "position": 1.0, "at": at,
            "duration": 9.0, "paused": false, "volume": 1.0,
            "queue": vec!["q"; queue], "index": 0 } }))
        .unwrap()
    }

    #[test]
    fn settle_keeps_a_close_clock_and_replaces_a_far_one() {
        let close = settle(report(1_000_000 + 4_000, 1), 1_000_000);
        assert_eq!(close.playing.unwrap().at, 1_004_000);
        let far = settle(report(1_000_000 - 60_000, 1), 1_000_000);
        assert_eq!(far.playing.unwrap().at, 1_000_000);
    }

    #[test]
    fn settle_caps_the_queue() {
        assert_eq!(
            settle(report(0, 600), 0).playing.unwrap().queue.len(),
            QUEUE_MAX
        );
    }

    #[test]
    fn player_values_are_checked() {
        let player = |command: &str, position, level, index| AppCommand::Player {
            command: command.into(),
            position,
            level,
            index,
        };
        assert!(player("seek", Some(600.0), None, None).validate().is_ok());
        assert!(player("seek", Some(-1.0), None, None).validate().is_err());
        assert!(player("seek", None, None, None).validate().is_err());
        assert!(player("volume", None, Some(0.5), None).validate().is_ok());
        assert!(player("volume", None, Some(3.0), None).validate().is_err());
        assert!(player("jump", None, None, Some(2)).validate().is_ok());
        assert!(player("jump", None, None, None).validate().is_err());
        assert!(player("toggle", None, None, None).validate().is_ok());
        assert!(player("explode", None, None, None).validate().is_err());
        let play = |n: usize, index, position| AppCommand::Play {
            items: vec!["track:1".into(); n],
            index,
            position,
        };
        assert!(play(3, 2, Some(40.0)).validate().is_ok());
        assert!(play(3, 3, None).validate().is_err());
        assert!(play(0, 0, None).validate().is_err());
        assert!(play(501, 0, None).validate().is_err());
        assert!(play(3, 0, Some(f64::NAN)).validate().is_err());
    }

    #[test]
    fn queue_edits_are_checked() {
        let queue = |action: &str, index, to, refs: usize| AppCommand::Queue {
            action: action.into(),
            index,
            to,
            refs: vec!["s-k-1".into(); refs],
            mode: None,
        };
        assert!(queue("move", Some(1), Some(3), 1).validate().is_ok());
        assert!(queue("move", Some(1), None, 1).validate().is_err());
        assert!(queue("move", Some(1), Some(3), 0).validate().is_err());
        assert!(queue("remove", None, None, 2).validate().is_ok());
        assert!(queue("remove", None, None, 0).validate().is_err());
        assert!(queue("remove", None, None, 501).validate().is_err());
        assert!(queue("next", None, None, 3).validate().is_ok());
        assert!(queue("append", None, None, 0).validate().is_err());
        assert!(queue("clear", None, None, 0).validate().is_ok());
        assert!(queue("shred", None, None, 1).validate().is_err());
        assert!(queue("shuffle", None, None, 0).validate().is_ok());
        let repeat = |mode: &str| AppCommand::Queue {
            action: "repeat".into(),
            index: None,
            to: None,
            refs: vec![],
            mode: Some(mode.into()),
        };
        assert!(repeat("all").validate().is_ok());
        assert!(repeat("forever").validate().is_err());
        // As the web app sends it.
        let sent: AppCommand = serde_json::from_value(serde_json::json!(
            { "type": "queue", "action": "remove", "refs": ["s-k-1", "s-k-2"] }
        ))
        .unwrap();
        assert!(sent.validate().is_ok());
    }

    #[tokio::test]
    async fn an_app_that_joins_hears_what_the_others_show() {
        let (apps, events) = (Apps::default(), EventBus::default());
        let mut heard = events.targeted.subscribe();
        let alex = || (1, "Alex".to_owned());
        apps.report(&events, 10, alex(), "Desk".into(), report(0, 1), true);
        apps.report(
            &events,
            20,
            (2, "Sam".into()),
            "Sam".into(),
            report(0, 0),
            true,
        );
        assert!(heard.try_recv().is_err(), "no other app of theirs is open");
        apps.report(&events, 11, alex(), "Laptop".into(), report(0, 0), true);
        let mut told = Vec::new();
        while let Ok((sessions, message)) = heard.try_recv() {
            let event: Value = serde_json::from_str(&message).unwrap();
            told.push((sessions.to_vec(), event["data"]["id"].as_i64().unwrap()));
        }
        assert_eq!(told, [(vec![10], 11), (vec![11], 10)]);
    }
}
