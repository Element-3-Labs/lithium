//! The apps open now, for agents: each app (a device session of a local account, with agent
//! control on) reports what it shows on its event connection, and runs the commands sent to it
//! there (`app.command`), answering with `reply`. People see and command their own apps; the
//! owner and admins (signed in, or with a `full` token) those of every local account.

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
    /// Device kind: desktop, browser, tv.
    pub platform: Option<String>,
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
}

impl Apps {
    /// Session `session` reports what it shows, on one more connection when `new`.
    pub fn report(
        &self,
        session: i64,
        user: (i64, String),
        device: String,
        report: AppReport,
        new: bool,
    ) {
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
    }

    /// One of session `session`'s reporting connections is gone or turned agent control off.
    pub fn withdraw(&self, session: i64) {
        let mut live = self.live.lock().expect("apps lock");
        if let Some(entry) = live.get_mut(&session) {
            entry.connections = entry.connections.saturating_sub(1);
            if entry.connections == 0 {
                live.remove(&session);
            }
        }
    }

    /// An app answers a command; only the app the command went to may.
    pub fn answer(&self, session: i64, reply: Reply) {
        let waiting = {
            let mut pending = self.pending.lock().expect("apps lock");
            match pending.get(&reply.id) {
                Some((to, _)) if *to == session => pending.remove(&reply.id),
                _ => None,
            }
        };
        if let Some(report) = &reply.report
            && let Some(entry) = self.live.lock().expect("apps lock").get_mut(&session)
        {
            entry.report = serde_json::to_value(report).unwrap_or_default();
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
    /// What it shows now, as it last said.
    pub report: Value,
}

/// The owner and admins may command everyone's apps when signed in or with a `full` token.
fn sees_all(current: &CurrentUser) -> bool {
    current.is_admin() && matches!(current.scope, None | Some(Scope::Full))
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
    /// A player control: pause, play, next, previous, stop, louder, softer, mute.
    Player { command: String },
    /// One of the actions the app listed for what's open (its `id`).
    Action { id: String },
}

const PLAYER: &[&str] = &[
    "pause", "play", "next", "previous", "stop", "louder", "softer", "mute",
];

impl AppCommand {
    fn validate(&self) -> Result<(), ApiError> {
        let ok = match self {
            Self::Navigate { path } => {
                path.starts_with('/') && !path.starts_with("//") && path.len() <= 500
            }
            Self::Say { text } => (1..=200).contains(&text.trim().chars().count()),
            Self::Player { command } => PLAYER.contains(&command.as_str()),
            Self::Action { id } => (1..=200).contains(&id.len()),
        };
        if ok {
            Ok(())
        } else {
            Err(ApiError::BadRequest(match self {
                Self::Navigate { .. } => "path must be an app path starting with /".into(),
                Self::Say { .. } => "text must be 1 to 200 characters".into(),
                Self::Player { .. } => format!("command must be one of: {}", PLAYER.join(", ")),
                Self::Action { .. } => "id must be one of the app's actions".into(),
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
    state.events.publish_to(
        &[id],
        "app.command",
        json!({ "id": request, "command": body, "by": by, "person": current.user.display_name }),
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
