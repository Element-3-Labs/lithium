//! Casting to another Lithium screen in the household: receivers announce themselves on their
//! event connection, any local account can list them, start a title on one (played as the
//! caster), and control it; the receiver reports its state back.

use std::collections::HashMap;
use std::sync::Mutex;

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{CurrentUser, UserKind};
use crate::error::ApiError;

/// What kind of screen a receiver is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum ReceiverKind {
    Tv,
    Desktop,
    Browser,
}

/// A receiver's announcement on its event connection (`{"type": "receiver", "data": …}`).
#[derive(Debug, Deserialize)]
pub struct Announcement {
    /// The screen's name; the device session's name when empty.
    #[serde(default)]
    pub name: String,
    pub kind: ReceiverKind,
}

#[derive(Debug, Clone)]
struct Live {
    name: String,
    kind: ReceiverKind,
    /// Open event connections that announced it (tabs, reconnects).
    connections: usize,
}

/// The receivers connected now, by device session. Local accounts only.
#[derive(Default)]
pub struct Receivers {
    live: Mutex<HashMap<i64, Live>>,
}

impl Receivers {
    /// Session `session` (of a local account) accepts casting on one more connection.
    pub fn announce(&self, session: i64, name: String, kind: ReceiverKind) {
        let mut live = self.live.lock().expect("receivers lock");
        let entry = live.entry(session).or_insert(Live {
            name: name.clone(),
            kind,
            connections: 0,
        });
        entry.name = name;
        entry.kind = kind;
        entry.connections += 1;
    }

    /// One of session `session`'s announcing connections is gone or withdrew.
    pub fn withdraw(&self, session: i64) {
        let mut live = self.live.lock().expect("receivers lock");
        if let Some(entry) = live.get_mut(&session) {
            entry.connections = entry.connections.saturating_sub(1);
            if entry.connections == 0 {
                live.remove(&session);
            }
        }
    }

    /// Whether session `session` is a receiver now.
    pub fn is_live(&self, session: i64) -> bool {
        self.live
            .lock()
            .expect("receivers lock")
            .contains_key(&session)
    }

    fn snapshot(&self) -> Vec<(i64, Live)> {
        self.live
            .lock()
            .expect("receivers lock")
            .iter()
            .map(|(id, live)| (*id, live.clone()))
            .collect()
    }
}

/// A screen in the household that can be cast to.
#[derive(Debug, Serialize, ToSchema)]
pub struct Receiver {
    /// Its device session.
    pub id: i64,
    pub name: String,
    pub kind: ReceiverKind,
    /// The caller's own device (the one asking).
    pub this_device: bool,
}

/// The name an announcement gives, else the device session's own.
pub async fn receiver_name(state: &AppState, session: i64, given: &str) -> String {
    let given = given.trim();
    if !given.is_empty() {
        return given.chars().take(100).collect();
    }
    sqlx::query_scalar("SELECT name FROM sessions WHERE id = ?")
        .bind(session)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten()
        .unwrap_or_else(|| "Lithium".into())
}

/// The household's screens that can be cast to: for a local account, every receiver signed in
/// to a local account of this server; nothing for a friend's (remote) account.
#[utoipa::path(get, path = "/cast/receivers", tag = "playback", responses((status = 200, body = Vec<Receiver>)))]
pub async fn receivers(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<Receiver>>, ApiError> {
    if current.user.kind != UserKind::Local {
        return Ok(Json(Vec::new()));
    }
    let mut out: Vec<Receiver> = state
        .receivers
        .snapshot()
        .into_iter()
        .map(|(id, live)| Receiver {
            id,
            name: live.name,
            kind: live.kind,
            this_device: id == current.session_id,
        })
        .collect();
    out.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then(a.id.cmp(&b.id))
    });
    Ok(Json(out))
}
