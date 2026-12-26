//! The Activity log: who signed in (or failed to), and what people changed on the server. API
//! calls are recorded by [`crate::auth::require_auth`] from [`ACTIONS`]; plays are read from
//! `plays` when the log is listed. Lines are kept 90 days.

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use utoipa::ToSchema;

/// What a line is about, to filter the log.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "snake_case")]
#[sqlx(rename_all = "snake_case")]
pub enum Kind {
    SignIn,
    Play,
    Settings,
    People,
    Libraries,
    Downloads,
    Requests,
}

/// How a line names what an API call acted on: the route's first `{…}` value looked up with
/// this query (before the call, so a deletion still has it), or the value itself.
#[derive(Clone, Copy)]
enum Name {
    Sql(&'static str),
    Value,
}

/// An API call the log keeps: `METHOD /route` (without `/api/v1`), its kind, its words.
pub struct Action {
    pub route: &'static str,
    kind: Kind,
    text: &'static str,
    name: Option<Name>,
}

const USER: Name = Name::Sql("SELECT username FROM users WHERE id = ?");
const LIBRARY: Name = Name::Sql("SELECT name FROM libraries WHERE id = ?");
const ITEM: Name = Name::Sql("SELECT title FROM items WHERE id = ?");
const INDEXER: Name = Name::Sql("SELECT name FROM indexers WHERE id = ?");
const PROFILE: Name = Name::Sql("SELECT name FROM quality_profiles WHERE id = ?");
const SHARE: Name = Name::Sql("SELECT name FROM network_shares WHERE id = ?");
const CHANNEL: Name = Name::Sql("SELECT name FROM server_channels WHERE id = ?");
const MODEL: Name = Name::Sql("SELECT name FROM ai_models WHERE id = ?");
const DOWNLOAD: Name = Name::Sql("SELECT name FROM downloads WHERE id = ?");
const LINKED_COPY: Name = Name::Sql("SELECT title FROM linked_copies WHERE id = ?");
const WANTED: Name = Name::Sql("SELECT title FROM wanted WHERE id = ?");
const COLLECTION: Name = Name::Sql("SELECT name FROM collections WHERE id = ?");
const REQUEST: Name = Name::Sql("SELECT title FROM requests WHERE id = ?");

const fn action(route: &'static str, kind: Kind, text: &'static str, name: Option<Name>) -> Action {
    Action {
        route,
        kind,
        text,
        name,
    }
}

use Kind::*;

pub const ACTIONS: &[Action] = &[
    // Settings
    action(
        "PUT /settings/downloads",
        Settings,
        "Changed the download settings",
        None,
    ),
    action(
        "PUT /settings/indexers",
        Settings,
        "Changed the indexer settings",
        None,
    ),
    action(
        "PUT /settings/jobs",
        Settings,
        "Changed which background jobs run",
        None,
    ),
    action(
        "PUT /settings/metadata",
        Settings,
        "Changed the posters and info settings",
        None,
    ),
    action(
        "PUT /settings/remote",
        Settings,
        "Changed remote access",
        None,
    ),
    action(
        "PUT /settings/server",
        Settings,
        "Changed the server’s name and access",
        None,
    ),
    action(
        "PUT /settings/subtitles",
        Settings,
        "Changed the subtitle settings",
        None,
    ),
    action(
        "POST /settings/scan-hook",
        Settings,
        "Set the scan hook",
        None,
    ),
    action(
        "DELETE /settings/scan-hook",
        Settings,
        "Removed the scan hook",
        None,
    ),
    action(
        "PUT /server/email",
        Settings,
        "Changed the email settings",
        None,
    ),
    action(
        "PUT /server/backups/settings",
        Settings,
        "Changed the backup settings",
        None,
    ),
    action(
        "POST /server/backups",
        Settings,
        "Backed up the server",
        None,
    ),
    action(
        "DELETE /server/backups/{name}",
        Settings,
        "Deleted backup",
        Some(Name::Value),
    ),
    action(
        "POST /server/restore/apply",
        Settings,
        "Restored a backup",
        None,
    ),
    action("POST /indexers", Settings, "Added an indexer", None),
    action(
        "POST /indexers/sources",
        Settings,
        "Added a source of site definitions",
        None,
    ),
    action(
        "PUT /indexers/sources/{id}",
        Settings,
        "Changed a source of site definitions",
        None,
    ),
    action(
        "DELETE /indexers/sources/{id}",
        Settings,
        "Removed a source of site definitions",
        None,
    ),
    action(
        "PATCH /indexers/{id}",
        Settings,
        "Changed indexer",
        Some(INDEXER),
    ),
    action(
        "DELETE /indexers/{id}",
        Settings,
        "Removed indexer",
        Some(INDEXER),
    ),
    action(
        "POST /quality-profiles",
        Settings,
        "Added a release rule",
        None,
    ),
    action(
        "PUT /quality-profiles/{id}",
        Settings,
        "Changed release rule",
        Some(PROFILE),
    ),
    action(
        "DELETE /quality-profiles/{id}",
        Settings,
        "Removed release rule",
        Some(PROFILE),
    ),
    action(
        "POST /network-shares",
        Settings,
        "Added a network share",
        None,
    ),
    action(
        "PATCH /network-shares/{id}",
        Settings,
        "Changed network share",
        Some(SHARE),
    ),
    action(
        "DELETE /network-shares/{id}",
        Settings,
        "Removed network share",
        Some(SHARE),
    ),
    action(
        "POST /server/channels",
        Settings,
        "Added a server channel",
        None,
    ),
    action(
        "PATCH /server/channels/{id}",
        Settings,
        "Changed server channel",
        Some(CHANNEL),
    ),
    action(
        "DELETE /server/channels/{id}",
        Settings,
        "Removed server channel",
        Some(CHANNEL),
    ),
    action("POST /models", Settings, "Added an AI model", None),
    action(
        "PUT /models/{id}",
        Settings,
        "Changed AI model",
        Some(MODEL),
    ),
    action(
        "DELETE /models/{id}",
        Settings,
        "Removed AI model",
        Some(MODEL),
    ),
    action("PUT /matches/ai", Settings, "Changed AI matching", None),
    action("POST /integrations", Settings, "Added a connection", None),
    action(
        "DELETE /integrations/{id}",
        Settings,
        "Removed a connection",
        None,
    ),
    // People
    action("POST /users", People, "Added a user", None),
    action("PATCH /users/{id}", People, "Changed user", Some(USER)),
    action("DELETE /users/{id}", People, "Deleted user", Some(USER)),
    action(
        "PUT /users/{id}/libraries",
        People,
        "Changed the libraries of",
        Some(USER),
    ),
    action("POST /invites", People, "Created an invite", None),
    action("DELETE /invites/{id}", People, "Deleted an invite", None),
    action(
        "POST /server-links/codes",
        People,
        "Created a code to link a server",
        None,
    ),
    action(
        "PUT /server-links/{id}",
        People,
        "Changed what a linked server gets",
        Some(USER),
    ),
    action(
        "DELETE /server-links/{id}",
        People,
        "Removed the link of",
        Some(USER),
    ),
    action("POST /linked-servers", People, "Linked a server", None),
    action(
        "DELETE /linked-servers/{id}",
        People,
        "Unlinked a server",
        None,
    ),
    action("PUT /me/password", People, "Changed their password", None),
    action("DELETE /me", People, "Deleted their account", None),
    action("POST /me/tokens", People, "Created an API token", None),
    action(
        "DELETE /me/tokens/{id}",
        People,
        "Revoked an API token",
        None,
    ),
    // Libraries
    action("POST /libraries", Libraries, "Added a library", None),
    action(
        "PATCH /libraries/{id}",
        Libraries,
        "Changed library",
        Some(LIBRARY),
    ),
    action(
        "DELETE /libraries/{id}",
        Libraries,
        "Deleted library",
        Some(LIBRARY),
    ),
    action(
        "POST /libraries/{id}/collections",
        Libraries,
        "Made a collection in",
        Some(LIBRARY),
    ),
    action(
        "PATCH /collections/{id}",
        Libraries,
        "Changed collection",
        Some(COLLECTION),
    ),
    action(
        "DELETE /collections/{id}",
        Libraries,
        "Deleted collection",
        Some(COLLECTION),
    ),
    action(
        "PUT /collections/{id}/items/{item}",
        Libraries,
        "Added a title to collection",
        Some(COLLECTION),
    ),
    action(
        "DELETE /collections/{id}/items/{item}",
        Libraries,
        "Took a title out of collection",
        Some(COLLECTION),
    ),
    action(
        "PUT /libraries/{id}/access",
        Libraries,
        "Changed who sees",
        Some(LIBRARY),
    ),
    action(
        "POST /libraries/{id}/scan",
        Libraries,
        "Scanned",
        Some(LIBRARY),
    ),
    action(
        "POST /libraries/{id}/metadata/refresh",
        Libraries,
        "Refreshed the info of",
        Some(LIBRARY),
    ),
    action(
        "POST /libraries/{id}/organize",
        Libraries,
        "Organized the files of",
        Some(LIBRARY),
    ),
    action(
        "PATCH /items/{id}/metadata",
        Libraries,
        "Edited the info of",
        Some(ITEM),
    ),
    action(
        "PUT /items/{id}/metadata/match",
        Libraries,
        "Changed the match of",
        Some(ITEM),
    ),
    action(
        "POST /organize/{run}/apply",
        Libraries,
        "Renamed files",
        None,
    ),
    action(
        "POST /organize/{run}/undo",
        Libraries,
        "Undid a renaming",
        None,
    ),
    action(
        "POST /imports/{id}/finish",
        Libraries,
        "Imported media from a computer",
        None,
    ),
    // Downloads
    action("POST /downloads", Downloads, "Added a download", None),
    action(
        "POST /downloads/torrent",
        Downloads,
        "Added a torrent file",
        None,
    ),
    action(
        "DELETE /downloads/{id}",
        Downloads,
        "Removed download",
        Some(DOWNLOAD),
    ),
    action(
        "POST /items/{id}/copy",
        Downloads,
        "Downloaded from a linked server",
        Some(ITEM),
    ),
    action(
        "DELETE /linked-copies/{id}",
        Downloads,
        "Removed download",
        Some(LINKED_COPY),
    ),
    action("POST /wanted", Downloads, "Added to Wanted", None),
    action(
        "DELETE /wanted/{id}",
        Downloads,
        "Removed from Wanted",
        Some(WANTED),
    ),
    // Requests
    action("POST /requests", Requests, "Asked for a title", None),
    action(
        "POST /requests/{id}/accept",
        Requests,
        "Accepted the request for",
        Some(REQUEST),
    ),
    action(
        "POST /requests/{id}/refuse",
        Requests,
        "Refused the request for",
        Some(REQUEST),
    ),
    action(
        "DELETE /requests/{id}",
        Requests,
        "Withdrew the request for",
        Some(REQUEST),
    ),
];

/// The action for an API call: `method` and its matched route, without `/api/v1`.
pub fn find(method: &str, route: &str) -> Option<&'static Action> {
    ACTIONS
        .iter()
        .find(|a| a.route.split_once(' ') == Some((method, route)))
}

/// The value of `route`'s first `{…}` segment in `path` (both without `/api/v1`).
fn first_value<'a>(route: &str, path: &'a str) -> Option<&'a str> {
    route
        .split('/')
        .zip(path.split('/'))
        .find(|(r, _)| r.starts_with('{'))
        .map(|(_, v)| v)
}

impl Action {
    /// Adds the line for this call by `who` (id and name).
    pub async fn record(&self, db: &SqlitePool, who: (i64, String), target: Option<&str>) {
        record(db, Some(who.0), &who.1, self.kind, self.text, target).await;
    }

    /// What the call acts on, by name, before it runs.
    pub async fn target(&self, db: &SqlitePool, path: &str) -> Option<String> {
        let (_, route) = self.route.split_once(' ')?;
        let value = first_value(route, path)?;
        match self.name? {
            Name::Value => Some(value.to_owned()),
            Name::Sql(sql) => sqlx::query_scalar(sql)
                .bind(value)
                .fetch_optional(db)
                .await
                .ok()
                .flatten(),
        }
    }
}

/// Adds a line, and drops those older than 90 days. A failure is only logged: the call it
/// records has already happened.
pub async fn record(
    db: &SqlitePool,
    user_id: Option<i64>,
    username: &str,
    kind: Kind,
    text: &str,
    target: Option<&str>,
) {
    let added = sqlx::query(
        "INSERT INTO activity_log (at, user_id, username, kind, text, target)
         VALUES (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), (SELECT id FROM users WHERE id = ?), ?, ?, ?, ?)",
    )
    .bind(user_id)
    .bind(username.chars().take(100).collect::<String>())
    .bind(kind)
    .bind(text)
    .bind(target)
    .execute(db)
    .await;
    let pruned = sqlx::query(
        "DELETE FROM activity_log WHERE at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-90 days')",
    )
    .execute(db)
    .await;
    if let Err(e) = added.and(pruned) {
        tracing::warn!(error = %e, "activity log not written");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_actions_and_the_value_they_act_on() {
        let delete = find("DELETE", "/users/{id}").unwrap();
        assert_eq!(delete.text, "Deleted user");
        assert!(find("GET", "/users/{id}").is_none());
        assert_eq!(
            first_value("/users/{id}/libraries", "/users/7/libraries"),
            Some("7")
        );
        assert_eq!(first_value("/settings/server", "/settings/server"), None);
    }

    #[test]
    fn every_route_is_listed_once() {
        let mut routes: Vec<_> = ACTIONS.iter().map(|a| a.route).collect();
        routes.sort();
        routes.dedup();
        assert_eq!(routes.len(), ACTIONS.len());
    }
}
