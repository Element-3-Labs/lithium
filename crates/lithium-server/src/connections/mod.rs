//! Other media apps Lithium reads, one way: Plex syncs (people's watch state, history, playlists,
//! ratings); Sonarr, Radarr and Lidarr are imported once, when an admin asks (`arr`); so are each
//! person's music favorites, ratings, plays and playlists from Jellyfin and Navidrome (`music`).
//! Nothing is written to them, and nothing they brought is removed when it leaves them.

pub mod arr;
pub mod jellyfin;
pub mod matching;
pub mod music;
pub mod navidrome;
pub mod override_;
pub mod placement;
pub mod plex;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{Context, Result, anyhow, bail};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tracing::{info, warn};
use utoipa::ToSchema;

use crate::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase", type_name = "TEXT")]
pub enum AppKind {
    Plex,
    Sonarr,
    Radarr,
    Lidarr,
    Jellyfin,
    Navidrome,
}

impl AppKind {
    /// Its name, as shown.
    pub fn name(self) -> &'static str {
        match self {
            AppKind::Plex => "Plex",
            AppKind::Sonarr => "Sonarr",
            AppKind::Radarr => "Radarr",
            AppKind::Lidarr => "Lidarr",
            AppKind::Jellyfin => "Jellyfin",
            AppKind::Navidrome => "Navidrome",
        }
    }

    /// Sonarr, Radarr or Lidarr: titles to monitor, imported by choice.
    pub fn is_arr(self) -> bool {
        matches!(self, AppKind::Sonarr | AppKind::Radarr | AppKind::Lidarr)
    }
}

/// A connection as the sync reads it (its secret opened).
#[derive(Debug, Clone)]
pub struct Connection {
    pub id: i64,
    pub kind: AppKind,
    pub url: String,
    pub secret: String,
    pub options: Value,
    /// A person's own Plex (from their Watch history), else none: the server's, for admins.
    pub owner: Option<i64>,
}

/// What a run did: counts by what happened, and the titles it couldn't place.
#[derive(Debug, Default, Serialize, Deserialize, ToSchema)]
pub struct SyncResult {
    /// e.g. `{"added": 35, "already": 5}` or `{"watched": 142, "positions": 12}`.
    pub counts: std::collections::BTreeMap<String, i64>,
    /// Titles not found in Lithium (at most 200), as the other app names them.
    pub unmatched: Vec<String>,
    /// What the run couldn't bring, and why (e.g. a shared Plex server keeps its play history).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub notes: Vec<String>,
}

impl SyncResult {
    pub fn count(&mut self, what: &str) {
        *self.counts.entry(what.to_owned()).or_default() += 1;
    }
    pub fn note(&mut self, note: &str) {
        self.notes.push(note.to_owned());
    }
    pub fn unmatched(&mut self, title: String) {
        self.count("unmatched");
        if self.unmatched.len() < 200 {
            self.unmatched.push(title);
        }
    }
}

/// An HTTP client for the other apps: short timeouts, no redirects to elsewhere.
pub fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        // An address that doesn't answer (another network, a VPN) fails fast, not after a minute.
        .connect_timeout(Duration::from_secs(10))
        .user_agent(format!("Lithium/{}", crate::VERSION))
        .build()
        .expect("http client")
}

/// A connection's row: id, kind, url, sealed secret, options, owner.
type Row = (i64, AppKind, String, Option<String>, String, Option<i64>);

/// Loads connection `id` with its secret opened.
pub async fn load(state: &AppState, id: i64) -> Result<Option<Connection>> {
    let row: Option<Row> = sqlx::query_as(
        "SELECT id, kind, url, secret, options, owner_user_id FROM app_connections WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    let Some((id, kind, url, secret, options, owner)) = row else {
        return Ok(None);
    };
    let secret = match secret {
        Some(sealed) => state.shares.secrets.open(&sealed).map_err(|_| {
            anyhow!("its key can't be read (the server's secrets key changed): enter it again")
        })?,
        None => String::new(),
    };
    Ok(Some(Connection {
        id,
        kind,
        url: url.trim_end_matches('/').to_owned(),
        secret,
        options: serde_json::from_str(&options).unwrap_or(Value::Null),
        owner,
    }))
}

/// Checks the connection answers with its key: the app's name and version.
pub async fn check(connection: &Connection) -> Result<String> {
    match connection.kind {
        AppKind::Plex => plex::check(connection).await,
        AppKind::Jellyfin => jellyfin::check(connection).await,
        AppKind::Navidrome => navidrome::check(connection).await,
        AppKind::Sonarr | AppKind::Radarr | AppKind::Lidarr => arr::check(connection).await,
    }
}

/// Adds or renames another app's person; a new one maps to the Lithium account of the same name.
pub async fn add_person(
    state: &AppState,
    connection: i64,
    external_id: &str,
    name: &str,
) -> Result<()> {
    let user: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM users WHERE kind = 'local' AND (lower(username) = lower(?1) OR lower(display_name) = lower(?1)) LIMIT 1",
    )
    .bind(name)
    .fetch_optional(&state.db)
    .await?;
    sqlx::query(
        "INSERT INTO app_connection_users (connection_id, external_id, external_name, user_id) VALUES (?, ?, ?, ?)
         ON CONFLICT (connection_id, external_id) DO UPDATE SET external_name = excluded.external_name",
    )
    .bind(connection)
    .bind(external_id)
    .bind(name)
    .bind(user)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// Runs the Plex syncs (hourly, and when asked), the music imports and the overrides (when
/// asked): one at a time per connection.
#[derive(Default)]
pub struct Syncer {
    /// The connections running, each with whether it's an override.
    running: Mutex<HashMap<i64, bool>>,
}

/// A connection's run slot, given back when dropped.
pub struct Slot {
    syncer: Arc<Syncer>,
    id: i64,
}

impl Drop for Slot {
    fn drop(&mut self) {
        self.syncer
            .running
            .lock()
            .expect("syncer lock")
            .remove(&self.id);
    }
}

impl Syncer {
    /// Takes connection `id`'s slot, unless something runs on it already.
    pub fn claim(self: &Arc<Self>, id: i64, overriding: bool) -> Option<Slot> {
        let mut running = self.running.lock().expect("syncer lock");
        if running.contains_key(&id) {
            return None;
        }
        running.insert(id, overriding);
        Some(Slot {
            syncer: Arc::clone(self),
            id,
        })
    }

    /// Syncs connection `id` now (in the background), unless it's already syncing. Returns
    /// whether a run started.
    pub fn request(self: &Arc<Self>, state: &AppState, id: i64) -> bool {
        self.start(state, id, false)
    }

    /// Erases what connection `id` (Plex, Jellyfin, Navidrome) brings, then imports it all again
    /// (in the background), unless something runs on it already. Returns whether it started.
    pub fn request_override(self: &Arc<Self>, state: &AppState, id: i64) -> bool {
        self.start(state, id, true)
    }

    fn start(self: &Arc<Self>, state: &AppState, id: i64, overriding: bool) -> bool {
        let Some(slot) = self.claim(id, overriding) else {
            return false;
        };
        let state = state.clone();
        tokio::spawn(async move {
            let job = format!("sync:{id}");
            let (name, kind): (String, AppKind) =
                sqlx::query_as("SELECT name, kind FROM app_connections WHERE id = ?")
                    .bind(id)
                    .fetch_optional(&state.db)
                    .await
                    .ok()
                    .flatten()
                    .unwrap_or_else(|| ("a connection".into(), AppKind::Plex));
            let doing = if overriding {
                "Overriding with"
            } else if kind == AppKind::Plex {
                "Syncing"
            } else {
                "Importing from"
            };
            state.jobs.start(&job, &format!("{doing} {name}"), 0, &[]);
            let outcome = sync_one(&state, id, overriding).await;
            state
                .jobs
                .finish(&job, if outcome.is_ok() { "done" } else { "failed" });
            if let Err(e) = outcome {
                warn!(
                    connection = id,
                    error = format!("{e:#}"),
                    "connection sync failed"
                );
                crate::notify::sources::problem(
                    &state,
                    format!("{doing} {name} failed"),
                    format!("{e:#}"),
                )
                .await;
            }
            drop(slot);
        });
        true
    }

    pub fn is_running(&self, id: i64) -> bool {
        self.running.lock().expect("syncer lock").contains_key(&id)
    }

    /// Whether connection `id` is being overridden now.
    pub fn is_overriding(&self, id: i64) -> bool {
        self.running
            .lock()
            .expect("syncer lock")
            .get(&id)
            .copied()
            .unwrap_or(false)
    }

    /// Waits until no sync runs (tests).
    pub async fn wait_idle(&self) {
        while !self.running.lock().expect("syncer lock").is_empty() {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }
}

/// Records how a run of connection `id` went: its result, or its problem.
pub async fn record(state: &AppState, id: i64, outcome: Result<&SyncResult, String>) -> Result<()> {
    let (result, error) = match outcome {
        Ok(result) => (Some(serde_json::to_string(result)?), None),
        Err(e) => (None, Some(e)),
    };
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE app_connections SET last_sync_at = {}, last_result = coalesce(?, last_result), last_error = ? WHERE id = ?",
        crate::auth::NOW
    )))
    .bind(result)
    .bind(error)
    .bind(id)
    .execute(&state.db)
    .await
    .context("cannot record the sync")?;
    Ok(())
}

/// Syncs one connection (after erasing what it brings, for an override) and records how it went.
async fn sync_one(state: &AppState, id: i64, overriding: bool) -> Result<()> {
    let Some(connection) = load(state, id).await? else {
        return Ok(());
    };
    let outcome = async {
        let erased = if overriding {
            Some(override_::erase(state, &connection).await?)
        } else {
            None
        };
        let mut result = match connection.kind {
            AppKind::Plex => plex::sync(state, &connection).await,
            AppKind::Jellyfin => jellyfin::import(state, &connection).await,
            AppKind::Navidrome => navidrome::import(state, &connection).await,
            AppKind::Sonarr | AppKind::Radarr | AppKind::Lidarr => {
                bail!("Sonarr, Radarr and Lidarr import instead")
            }
        }?;
        if let Some(erased) = erased {
            result.counts.insert("erased".into(), erased);
        }
        Ok(result)
    }
    .await;
    record(state, id, outcome.as_ref().map_err(|e| format!("{e:#}"))).await?;
    if let Ok(result) = outcome {
        info!(connection = id, counts = ?result.counts, "connection synced");
    }
    Ok(())
}

/// Syncs every Plex connection each hour.
pub fn spawn(state: AppState) {
    tokio::spawn(async move {
        let mut hourly = tokio::time::interval(Duration::from_secs(60 * 60));
        loop {
            hourly.tick().await;
            let ids: Vec<i64> =
                sqlx::query_scalar("SELECT id FROM app_connections WHERE kind = 'plex'")
                    .fetch_all(&state.db)
                    .await
                    .unwrap_or_default();
            for id in ids {
                state.connections.request(&state, id);
            }
        }
    });
}
