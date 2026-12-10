//! Override: erase what Lithium holds of the kinds a connection covers, for the people mapped to
//! it, then import everything again, so the other app becomes the truth. Plex: each person's
//! watch state, history, ratings and copied playlists (as its options choose). Jellyfin and
//! Navidrome: each person's music plays, ratings, favorites and copied playlists (listening
//! history stays: they don't bring it back). Sonarr, Radarr, Lidarr: the wanted movies or shows,
//! or the followed artists, replaced by the app's list (files and downloads stay).
//!
//! The database is copied first (`before-override/`, the newest few kept). The erase is one
//! transaction, written with removal stamps so a person's other servers don't give it back.
//! Nothing goes to a listening service: rows are deleted directly.
//!
//! shortcut: Lithium doesn't record where a play state, rating or favorite came from, so all of a
//! person's state of those kinds goes, wherever it came from; erasing only what the app brought
//! would need a source column on each of those rows.

use std::path::{Path, PathBuf};

use anyhow::{Context, Result, anyhow, bail};
use serde::Serialize;
use sqlx::SqliteConnection;
use utoipa::ToSchema;

use super::arr::{self, ImportChoice, ImportState};
use super::plex::Options;
use super::{AppKind, Connection, SyncResult, placement};
use crate::AppState;
use crate::error::ApiError;

/// Where the copies of the database taken before an override go, under the data folder.
pub const COPIES: &str = "before-override";
/// How many copies are kept.
const KEEP: usize = 3;

/// What an override erases for one person.
#[derive(Debug, Default, Serialize, ToSchema)]
pub struct OverridePerson {
    pub user_id: i64,
    pub name: String,
    /// Play states (watched, positions, play counts).
    pub states: i64,
    /// Listening and watch history.
    pub plays: i64,
    pub ratings: i64,
    /// Entries of their Favorites.
    pub favorites: i64,
    /// Playlists copied from the app.
    pub playlists: i64,
}

/// What an override of a connection erases before importing again.
#[derive(Debug, Serialize, ToSchema)]
pub struct OverridePlan {
    /// The people mapped to the app (the others keep everything).
    pub people: Vec<OverridePerson>,
    /// Sonarr and Radarr: the wanted shows or movies.
    pub wanted: Option<i64>,
    /// Lidarr: the followed artists.
    pub artists: Option<i64>,
    /// Where the copy of the database taken first is kept.
    pub copy_folder: String,
}

/// What an app's override covers for each person.
struct Scope {
    kinds: &'static [&'static str],
    states: bool,
    plays: bool,
    ratings: bool,
    favorites: bool,
    playlists: bool,
}

fn scope(connection: &Connection) -> Scope {
    match connection.kind {
        AppKind::Plex => {
            let options = Options::of(connection);
            Scope {
                kinds: &["movie", "episode", "track"],
                states: options.watched,
                plays: options.history,
                ratings: options.ratings,
                favorites: false,
                playlists: options.playlists,
            }
        }
        _ => Scope {
            kinds: &["track"],
            states: true,
            plays: false,
            ratings: true,
            favorites: true,
            playlists: true,
        },
    }
}

/// The wanted kind an *arr app fills; none for Lidarr (followed artists).
fn wanted_kind(kind: AppKind) -> Option<&'static str> {
    match kind {
        AppKind::Radarr => Some("movie"),
        AppKind::Sonarr => Some("show"),
        _ => None,
    }
}

/// The Lithium people mapped to the connection, with their names.
async fn people(conn: &mut SqliteConnection, connection: i64) -> Result<Vec<(i64, String)>> {
    Ok(sqlx::query_as(
        "SELECT DISTINCT u.id, coalesce(nullif(u.display_name, ''), u.username) FROM app_connection_users c
         JOIN users u ON u.id = c.user_id WHERE c.connection_id = ? ORDER BY 2",
    )
    .bind(connection)
    .fetch_all(conn)
    .await?)
}

/// The playlists the connection copied that `user` owns (from its `playlist …` and
/// `collection …` marks).
async fn copied(
    conn: &mut SqliteConnection,
    connection: &Connection,
    user: i64,
) -> Result<Vec<i64>> {
    // A mark outlives a playlist deleted in Lithium, and SQLite gives its id to the next playlist
    // made: only a copy (still described "From <app>") is taken.
    // shortcut: a copy whose description was edited stays; dropping a playlist's marks when it's
    // deleted would make the description check unneeded.
    Ok(sqlx::query_scalar(
        "SELECT p.id FROM playlists p JOIN app_sync_marks m ON CAST(m.value AS INTEGER) = p.id
         WHERE m.connection_id = ? AND (m.key LIKE 'playlist %' OR m.key LIKE 'collection %') AND p.owner_id = ?
             AND p.description = ?",
    )
    .bind(connection.id)
    .bind(user)
    .bind(format!("From {}", connection.kind.name()))
    .fetch_all(conn)
    .await?)
}

async fn count(conn: &mut SqliteConnection, table: &str, user: i64, kinds: &str) -> Result<i64> {
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT count(*) FROM {table} WHERE user_id = ? AND item_id IN
            (SELECT id FROM items WHERE kind IN (SELECT value FROM json_each(?)))"
    )))
    .bind(user)
    .bind(kinds)
    .fetch_one(conn)
    .await?)
}

/// The Favorites of `user`, if made.
async fn favorites_of(conn: &mut SqliteConnection, user: i64) -> Result<Option<i64>> {
    Ok(
        sqlx::query_scalar("SELECT id FROM playlists WHERE owner_id = ? AND kind = 'favorites'")
            .bind(user)
            .fetch_optional(conn)
            .await?,
    )
}

/// Counts what an override of the connection would erase.
pub async fn plan(state: &AppState, connection: &Connection) -> Result<OverridePlan> {
    let mut conn = state.db.acquire().await?;
    let copy_folder = state.data_dir.join(COPIES).to_string_lossy().into_owned();
    if connection.kind.is_arr() {
        let n: i64 = match wanted_kind(connection.kind) {
            Some(kind) => {
                sqlx::query_scalar("SELECT count(*) FROM wanted WHERE kind = ?")
                    .bind(kind)
                    .fetch_one(&mut *conn)
                    .await?
            }
            None => {
                sqlx::query_scalar("SELECT count(*) FROM monitored_artists")
                    .fetch_one(&mut *conn)
                    .await?
            }
        };
        let lidarr = connection.kind == AppKind::Lidarr;
        return Ok(OverridePlan {
            people: Vec::new(),
            wanted: (!lidarr).then_some(n),
            artists: lidarr.then_some(n),
            copy_folder,
        });
    }
    let scope = scope(connection);
    let kinds = serde_json::to_string(scope.kinds).expect("strings");
    let mut out = Vec::new();
    for (user, name) in people(&mut conn, connection.id).await? {
        let mut person = OverridePerson {
            user_id: user,
            name,
            ..Default::default()
        };
        if scope.states {
            person.states = count(&mut conn, "user_item_state", user, &kinds).await?;
        }
        if scope.plays {
            person.plays = count(&mut conn, "plays", user, &kinds).await?;
        }
        if scope.ratings {
            person.ratings = count(&mut conn, "user_ratings", user, &kinds).await?;
        }
        if scope.favorites
            && let Some(favorites) = favorites_of(&mut conn, user).await?
        {
            person.favorites = sqlx::query_scalar(
                "SELECT count(*) FROM playlist_items WHERE playlist_id = ? AND item_id IN
                    (SELECT id FROM items WHERE kind IN (SELECT value FROM json_each(?)))",
            )
            .bind(favorites)
            .bind(&kinds)
            .fetch_one(&mut *conn)
            .await?;
        }
        if scope.playlists {
            person.playlists = copied(&mut conn, connection, user).await?.len() as i64;
        }
        out.push(person);
    }
    Ok(OverridePlan {
        people: out,
        wanted: None,
        artists: None,
        copy_folder,
    })
}

/// Copies the database to `<data>/before-override/`, keeping the newest few copies.
async fn copy_database(state: &AppState, connection: &Connection) -> Result<PathBuf> {
    let dir = state.data_dir.join(COPIES);
    std::fs::create_dir_all(&dir).context("cannot make the folder for the database copy")?;
    // The time first, so the names sort oldest first.
    let file = dir.join(format!(
        "{}-{}-{}.db",
        chrono::Utc::now().format("%Y%m%dT%H%M%S%.3fZ"),
        connection.kind.name().to_lowercase(),
        connection.id
    ));
    sqlx::query("VACUUM INTO ?")
        .bind(file.to_string_lossy().as_ref())
        .execute(&state.db)
        .await
        .context("cannot copy the database before overriding")?;
    prune(&dir)?;
    Ok(file)
}

/// Keeps the newest [`KEEP`] copies.
fn prune(dir: &Path) -> Result<()> {
    let mut copies: Vec<PathBuf> = std::fs::read_dir(dir)?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().is_some_and(|x| x == "db"))
        .collect();
    copies.sort();
    let old = copies.len().saturating_sub(KEEP);
    for path in &copies[..old] {
        std::fs::remove_file(path)?;
    }
    Ok(())
}

/// Erases what the connection's import brings for its mapped people (Plex, Jellyfin, Navidrome),
/// after checking the app answers and copying the database. Returns how many rows went.
pub async fn erase(state: &AppState, connection: &Connection) -> Result<i64> {
    // An app that doesn't answer would leave the people with nothing.
    super::check(connection).await?;
    copy_database(state, connection).await?;
    let scope = scope(connection);
    let mut tx = crate::db::begin_write(&state.db).await?;
    let users = people(&mut tx, connection.id).await?;
    let kinds = serde_json::to_string(scope.kinds).expect("strings");
    let mut erased = 0;
    let mut playlists = Vec::new();
    for (user, _) in &users {
        let user = *user;
        if scope.states {
            erased += crate::sync::forget_states(&mut tx, user, scope.kinds).await?;
        }
        for (on, table) in [(scope.plays, "plays"), (scope.ratings, "user_ratings")] {
            if on {
                erased += sqlx::query(sqlx::AssertSqlSafe(format!(
                    "DELETE FROM {table} WHERE user_id = ? AND item_id IN
                        (SELECT id FROM items WHERE kind IN (SELECT value FROM json_each(?)))"
                )))
                .bind(user)
                .bind(&kinds)
                .execute(&mut *tx)
                .await?
                .rows_affected();
            }
        }
        if scope.favorites
            && let Some(favorites) = favorites_of(&mut tx, user).await?
        {
            erased += crate::sync::forget_favorites(&mut tx, user, favorites, scope.kinds).await?;
            sqlx::query(sqlx::AssertSqlSafe(format!(
                "UPDATE playlists SET updated_at = {} WHERE id = ?",
                crate::auth::NOW
            )))
            .bind(favorites)
            .execute(&mut *tx)
            .await?;
            playlists.push(favorites);
            // Each favorite is imported again.
            sqlx::query("DELETE FROM app_sync_marks WHERE connection_id = ? AND key LIKE ?")
                .bind(connection.id)
                .bind(format!("favorite {user} %"))
                .execute(&mut *tx)
                .await?;
        }
        if scope.playlists {
            for playlist in copied(&mut tx, connection, user).await? {
                crate::sync::forget_playlist(&mut tx, playlist).await?;
                playlists.push(playlist);
                erased += 1;
            }
        }
    }
    if scope.playlists {
        // Copied again: the marks of the playlists gone (a person not mapped keeps theirs).
        sqlx::query(
            "DELETE FROM app_sync_marks WHERE connection_id = ? AND (key LIKE 'playlist %' OR key LIKE 'collection %')
             AND CAST(value AS INTEGER) NOT IN (SELECT id FROM playlists WHERE description = ?)",
        )
        .bind(connection.id)
        .bind(format!("From {}", connection.kind.name()))
        .execute(&mut *tx)
        .await?;
    }
    if scope.plays {
        // Plex's whole history is read again.
        sqlx::query("DELETE FROM app_sync_marks WHERE connection_id = ? AND key LIKE 'history %'")
            .bind(connection.id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    for id in playlists {
        state
            .events
            .publish("playlist.changed", serde_json::json!({ "id": id }));
    }
    for (user, _) in &users {
        crate::sync::changed(state, *user).await?;
    }
    Ok(erased as i64)
}

/// Replaces the wanted list of an *arr app's kind (or the followed artists) with every title the
/// app monitors, placed in the libraries suggested; nothing is searched now.
pub async fn replace_arr(
    state: &AppState,
    connection: &Connection,
) -> Result<SyncResult, ApiError> {
    let bad = |e: anyhow::Error| ApiError::BadRequest(format!("{e:#}"));
    let kind = match connection.kind {
        AppKind::Radarr => "movie",
        AppKind::Sonarr => "show",
        AppKind::Lidarr => "artist",
        _ => return Err(bad(anyhow!("not an *arr app"))),
    };
    // Read first: an app that doesn't answer leaves the list as it is.
    let rows = arr::import_list(state, connection).await.map_err(bad)?;
    if !rows.is_empty() && placement::libraries(state, kind).await?.is_empty() {
        let library = match kind {
            "movie" => "movies",
            "show" => "shows",
            _ => "music",
        };
        return Err(bad(anyhow!("add a {library} library first")));
    }
    copy_database(state, connection).await.map_err(bad)?;
    let mut tx = crate::db::begin_write(&state.db).await?;
    match wanted_kind(connection.kind) {
        Some(kind) => {
            sqlx::query("DELETE FROM wanted WHERE kind = ?")
                .bind(kind)
                .execute(&mut *tx)
                .await?
        }
        None => {
            sqlx::query("DELETE FROM monitored_artists")
                .execute(&mut *tx)
                .await?
        }
    };
    tx.commit().await?;
    state
        .events
        .publish("wanted.changed", serde_json::json!({ "id": null }));
    let choices: Vec<ImportChoice> = arr::import_list(state, connection)
        .await
        .map_err(bad)?
        .into_iter()
        .filter_map(|row| match row.state {
            ImportState::Monitor => Some(ImportChoice {
                key: row.key,
                library_id: None,
            }),
            ImportState::Want => Some(ImportChoice {
                key: row.key,
                library_id: Some(row.suggested_library_id?),
            }),
            _ => None,
        })
        .collect();
    arr::import(state, connection, &choices, false).await
}

/// Whether `confirm` names the connection (as the person typed it).
pub fn confirmed(name: &str, confirm: &str) -> Result<()> {
    if confirm.trim() != name.trim() {
        bail!("type the connection's name, {name}, to confirm");
    }
    Ok(())
}
