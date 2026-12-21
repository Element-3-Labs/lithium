//! What needs the owner's hand, gathered from the settings that already know it (the public
//! name's DNS check, backups, indexers, connections, server channels, subtitles, shares), for
//! the banner on Home.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::Admin;
use crate::error::ApiError;
use crate::metadata::setting;

#[derive(Debug, Serialize, ToSchema, PartialEq)]
pub struct Warning {
    /// Stable: `public_name`, `backup_failed`, `backup_same_disk`, `indexer`, `connection`,
    /// `server_channel`, `subtitles_key`, `share_offline`, `linked_libraries`.
    pub kind: &'static str,
    /// What's wrong, in a sentence.
    pub text: String,
    /// The server settings page that fixes it (`/settings/server`), under `/server/<key>`.
    pub path: &'static str,
}

fn warning(kind: &'static str, path: &'static str, text: impl Into<String>) -> Warning {
    Warning {
        kind,
        text: text.into(),
        path,
    }
}

/// What needs fixing on this server now (owners and admins), less what the caller has
/// acknowledged.
#[utoipa::path(operation_id = "server_warnings", get, path = "/server/warnings", tag = "server",
    responses((status = 200, body = Vec<Warning>), (status = 403, body = crate::error::Problem)))]
pub async fn list(
    State(state): State<AppState>,
    Admin(current): Admin,
) -> Result<Json<Vec<Warning>>, ApiError> {
    let all = gather(&state).await?;
    let user = current.user.id;
    let acks: Vec<(String, String)> =
        sqlx::query_as("SELECT kind, text FROM warning_acks WHERE user_id = ?")
            .bind(user)
            .fetch_all(&state.db)
            .await?;
    let is_current =
        |(kind, text): &(String, String)| all.iter().any(|w| w.kind == kind && &w.text == text);
    // An ack for a warning that's gone is dropped: if the problem comes back, it shows again.
    for (kind, text) in acks.iter().filter(|a| !is_current(a)) {
        sqlx::query("DELETE FROM warning_acks WHERE user_id = ? AND kind = ? AND text = ?")
            .bind(user)
            .bind(kind)
            .bind(text)
            .execute(&state.db)
            .await?;
    }
    Ok(Json(
        all.into_iter()
            .filter(|w| !acks.iter().any(|(k, t)| k == w.kind && t == &w.text))
            .collect(),
    ))
}

/// A warning as Home showed it, to acknowledge.
#[derive(Debug, Deserialize, ToSchema)]
pub struct Ack {
    pub kind: String,
    pub text: String,
}

/// Hides a warning for the caller while it reads the same ("Got it").
#[utoipa::path(operation_id = "ack_server_warning", post, path = "/server/warnings/ack", tag = "server",
    request_body = Ack,
    responses((status = 204), (status = 403, body = crate::error::Problem)))]
pub async fn ack(
    State(state): State<AppState>,
    Admin(current): Admin,
    Json(body): Json<Ack>,
) -> Result<StatusCode, ApiError> {
    sqlx::query("INSERT OR IGNORE INTO warning_acks (user_id, kind, text) VALUES (?, ?, ?)")
        .bind(current.user.id)
        .bind(&body.kind)
        .bind(&body.text)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Every warning on this server, for anyone.
async fn gather(state: &AppState) -> Result<Vec<Warning>, ApiError> {
    let db = &state.db;
    let mut out = Vec::new();

    if let Some(name) = setting(db, crate::public_name::SETTING_NAME).await? {
        let status = setting(db, crate::public_name::SETTING_STATUS).await?;
        let text = match status.as_deref() {
            Some("verified") => None,
            Some("mismatch") => Some(format!(
                "{name}’s DNS record points to another Lithium server."
            )),
            Some("unreachable") => Some(format!("Lithium couldn’t check {name} in DNS.")),
            _ => Some(format!("{name} isn’t verified: its DNS record is missing.")),
        };
        out.extend(text.map(|t| warning("public_name", "/settings/server", t)));
    }

    let backups = crate::backup::settings(state).await?;
    if backups
        .schedule
        .next_due(chrono::Local::now().naive_local())
        .is_some()
    {
        if let Some(last) = crate::backup::last_run(db).await?
            && !last.ok
        {
            let why = last.error.map(|e| format!(": {e}")).unwrap_or_default();
            out.push(warning(
                "backup_failed",
                "/settings/backups",
                format!("The last backup failed{why}"),
            ));
        }
        let own_disk = crate::backup::Settings::default_for(&state.data_dir)
            .destination
            .folder();
        if own_disk.is_some() && backups.destination.folder() == own_disk {
            out.push(warning(
                "backup_same_disk",
                "/settings/backups",
                "Backups are on the server’s own disk: a failed disk would take them with it.",
            ));
        }
    }

    let failing = |sql: &'static str| sqlx::query_as::<_, (String, String)>(sql).fetch_all(db);
    for (name, error) in failing(
        "SELECT name, last_error FROM indexers WHERE enabled AND last_error IS NOT NULL ORDER BY name",
    )
    .await?
    {
        out.push(warning("indexer", "/settings/indexers", format!("Indexer {name} fails: {error}")));
    }
    for (name, error) in failing(
        "SELECT name, last_error FROM app_connections WHERE last_error IS NOT NULL AND owner_user_id IS NULL ORDER BY name",
    )
    .await?
    {
        out.push(warning(
            "connection",
            "/settings/connections",
            format!("Connection {name} fails: {error}"),
        ));
    }
    for (name, error) in failing(
        "SELECT name, last_error FROM server_channels WHERE enabled AND last_error IS NOT NULL ORDER BY name",
    )
    .await?
    {
        out.push(warning(
            "server_channel",
            "/settings/notifications",
            format!("Notification channel {name} fails: {error}"),
        ));
    }

    let languages = setting(db, crate::subtitles::opensubtitles::SETTING_LANGUAGES).await?;
    let wants_subtitles = languages.is_some_and(|l| !matches!(l.trim(), "" | "[]"));
    if wants_subtitles
        && setting(db, crate::subtitles::opensubtitles::SETTING_KEY)
            .await?
            .is_none()
    {
        out.push(warning(
            "subtitles_key",
            "/settings/subtitles",
            "Subtitles are wanted in some languages, but there’s no OpenSubtitles API key.",
        ));
    }

    let shares: Vec<(i64, String)> =
        sqlx::query_as("SELECT id, name FROM network_shares ORDER BY name")
            .fetch_all(db)
            .await?;
    for (id, name) in shares {
        if state.shares.health(id).state() == "offline" {
            out.push(warning(
                "share_offline",
                "/settings/shares",
                format!("Network share {name} is offline."),
            ));
        }
    }

    let waiting: Vec<(String, i64)> = sqlx::query_as(
        "SELECT l.server_name, count(*) FROM links l JOIN link_libraries ll ON ll.link_id = l.id
         WHERE l.status != 'removed' AND ll.target_library_id IS NULL
         GROUP BY l.id ORDER BY l.server_name",
    )
    .fetch_all(db)
    .await?;
    for (name, count) in waiting {
        out.push(warning(
            "linked_libraries",
            "/settings/linked",
            if count == 1 {
                format!("{name} shares a library that doesn’t show here yet.")
            } else {
                format!("{name} shares {count} libraries that don’t show here yet.")
            },
        ));
    }
    Ok(out)
}
