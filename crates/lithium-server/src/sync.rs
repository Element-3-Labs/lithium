//! A person's own data as stamped entries, so every server they use keeps a copy: settings
//! (`setting:<name>`), watch history (`state:<ref>`), Favorites and Later (`favorite:<ref>`,
//! `later:<ref>`), manual playlists (`playlist:<sync_id>`) and an account holder's profiles
//! (`profile:<uid>`, see `crate::api::profiles`). Titles are named by provider id (`<ref>`, as the
//! apps' `providerRef`/`childRef`), the same on every server.
//!
//! Every write path stamps its entry ([`touch`]); the apps read each server's entries and give the
//! others what they lack ([`apply`]): the newest change wins per entry, a tie keeps the stored one.
//! An entry for a title this server doesn't have waits (`pending`) until a scan or a match brings
//! it ([`apply_pending`]).

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{NOW, USER_COLUMNS, User};
use crate::error::ApiError;

/// The ref of item `i` (its parent `p`, grandparent `g`): `tmdb-603`, `thetvdb-81189~2e5`
/// (episode), `thetvdb-81189~2` (season), `mb-<album>~t3` (track); NULL without a provider id.
/// Migration 0073 inlines the same expression.
/// shortcut: tracks have no disc number here, so two discs' track 3 share `~t3` (the first wins); a
/// disc column would make it `~d1t3`.
pub const REF: &str = "CASE i.kind
    WHEN 'episode' THEN (CASE WHEN g.kind = 'show' THEN coalesce('thetvdb-' || json_extract(g.external_ids, '$.thetvdb'), 'tvmaze-' || json_extract(g.external_ids, '$.tvmaze'), 'tmdb-' || json_extract(g.external_ids, '$.tmdb'), 'imdb-' || json_extract(g.external_ids, '$.imdb')) END) || '~' || p.index_number || 'e' || i.index_number
    WHEN 'season' THEN (CASE WHEN p.kind = 'show' THEN coalesce('thetvdb-' || json_extract(p.external_ids, '$.thetvdb'), 'tvmaze-' || json_extract(p.external_ids, '$.tvmaze'), 'tmdb-' || json_extract(p.external_ids, '$.tmdb'), 'imdb-' || json_extract(p.external_ids, '$.imdb')) END) || '~' || i.index_number
    WHEN 'track' THEN (CASE WHEN p.kind = 'album' THEN 'mb-' || json_extract(p.external_ids, '$.musicbrainz') END) || '~t' || i.index_number
    WHEN 'show' THEN coalesce('thetvdb-' || json_extract(i.external_ids, '$.thetvdb'), 'tvmaze-' || json_extract(i.external_ids, '$.tvmaze'), 'tmdb-' || json_extract(i.external_ids, '$.tmdb'), 'imdb-' || json_extract(i.external_ids, '$.imdb'))
    WHEN 'artist' THEN 'mb-' || json_extract(i.external_ids, '$.musicbrainz')
    WHEN 'album' THEN 'mb-' || json_extract(i.external_ids, '$.musicbrainz')
    WHEN 'movie' THEN coalesce('tmdb-' || json_extract(i.external_ids, '$.tmdb'), 'imdb-' || json_extract(i.external_ids, '$.imdb'))
    WHEN 'video' THEN coalesce('tmdb-' || json_extract(i.external_ids, '$.tmdb'), 'imdb-' || json_extract(i.external_ids, '$.imdb'))
END";

/// Joins item `i` to its parent `p` and grandparent `g`, for [`REF`].
const FAMILY: &str = "JOIN items i ON i.id = e.item_id LEFT JOIN items p ON p.id = i.parent_id LEFT JOIN items g ON g.id = p.parent_id";

/// Settings kept in `users` columns, and the SQL reading each as JSON.
const COLUMNS: [(&str, &str); 13] = [
    // The holder's PIN, as its hash: asked on every server when a profile opens their account.
    ("pin", "json_quote(pin_hash)"),
    ("audio_language", "json_quote(audio_language)"),
    ("subtitle_mode", "json_quote(subtitle_mode)"),
    ("subtitle_language", "json_quote(subtitle_language)"),
    ("spoken_language", "json_quote(spoken_language)"),
    ("content_language", "json_quote(content_language)"),
    ("email", "json_quote(email)"),
    (
        "advanced",
        "CASE WHEN advanced THEN 'true' ELSE 'false' END",
    ),
    (
        "share_activity",
        "CASE WHEN share_activity THEN 'true' ELSE 'false' END",
    ),
    (
        "keep_finished_in_later",
        "CASE WHEN keep_finished_in_later THEN 'true' ELSE 'false' END",
    ),
    ("equalizer", "coalesce(equalizer, 'null')"),
    ("sidebar", "coalesce(sidebar, 'null')"),
    ("notifications", "coalesce(notifications, 'null')"),
];
/// Settings only the apps read (Home layout, crossfade, subtitle size, ratings, the assistant's
/// button): kept as they are.
const APP_SETTINGS: [&str; 5] = [
    "home",
    "crossfade",
    "subtitle_size",
    "ratings",
    "assistant_button",
];
/// Largest value of an app setting, as JSON.
const MAX_APP_SETTING: usize = 8 * 1024;
const MAX_KEY: usize = 300;
const MAX_PLAYLIST_ITEMS: usize = 10_000;
/// Entries per read, and per write.
pub const PAGE: i64 = 1000;
/// Stamps further ahead than this are refused: a wrong clock would win forever.
const MAX_AHEAD_MS: i64 = 24 * 3600 * 1000;

/// One stamped entry, as the API carries it.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[schema(as = SyncEntry)]
pub struct Entry {
    /// `setting:<name>`, `state:<ref>`, `favorite:<ref>`, `later:<ref>`, `playlist:<id>` or
    /// `profile:<uid>`.
    pub key: String,
    /// The entry's value (`null` when deleted).
    pub value: Value,
    /// When it changed, in milliseconds since 1970 (0: unknown, older than any change).
    pub changed_at: i64,
    #[serde(default)]
    pub deleted: bool,
    /// Its place in this server's changes (ignored when writing).
    #[serde(default)]
    pub seq: i64,
}

/// A provider ref, parsed.
#[derive(Debug, PartialEq)]
pub struct Ref {
    /// The key in `external_ids`.
    pub provider: &'static str,
    pub id: String,
    pub child: Child,
}

#[derive(Debug, PartialEq)]
pub enum Child {
    None,
    Season(i64),
    Episode(i64, i64),
    Track(i64),
}

/// Reads a ref; `None` when it isn't one.
pub fn parse_ref(text: &str) -> Option<Ref> {
    let (base, child) = match text.split_once('~') {
        Some((_, "")) => return None,
        Some(split) => split,
        None => (text, ""),
    };
    let (short, id) = base.split_once('-')?;
    let provider = match short {
        "mb" => "musicbrainz",
        "tmdb" => "tmdb",
        "imdb" => "imdb",
        "thetvdb" => "thetvdb",
        "tvmaze" => "tvmaze",
        _ => return None,
    };
    let number = |s: &str| {
        (!s.is_empty() && s.len() < 10 && s.bytes().all(|b| b.is_ascii_digit()))
            .then(|| s.parse().ok())
            .flatten()
    };
    let child = if child.is_empty() {
        Child::None
    } else if let Some(track) = child.strip_prefix('t') {
        Child::Track(number(track)?)
    } else if let Some((season, episode)) = child.split_once('e') {
        Child::Episode(number(season)?, number(episode)?)
    } else {
        Child::Season(number(child)?)
    };
    let valid_id = !id.is_empty()
        && id.len() <= 100
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    let fits = match child {
        Child::Track(_) => provider == "musicbrainz",
        Child::Season(_) | Child::Episode(..) => provider != "musicbrainz",
        Child::None => true,
    };
    (valid_id && fits).then(|| Ref {
        provider,
        id: id.to_owned(),
        child,
    })
}

/// The items `text` names on this server: every copy (several libraries may hold one title).
/// shortcut: a bare `tmdb-603` matches a movie and a show of that number alike (TMDB numbers them
/// apart); kind-qualified refs would tell them apart.
pub async fn resolve(conn: &mut SqliteConnection, text: &str) -> Result<Vec<i64>, sqlx::Error> {
    let Some(r) = parse_ref(text) else {
        return Ok(Vec::new());
    };
    // Literal paths, so the provider indexes (0050, 0073) apply.
    let top = |kinds: &str| {
        let parent = if r.provider == "musicbrainz" {
            ""
        } else {
            "AND parent_id IS NULL"
        };
        format!(
            "SELECT id FROM items WHERE json_extract(external_ids, '$.{}') = ?1 {parent} AND kind IN ({kinds})",
            r.provider
        )
    };
    // Every query takes the id and two numbers (unused ones match anything).
    let (sql, a, b) = match r.child {
        Child::None => (
            format!(
                "{} AND ?2 + ?3 = 0",
                top("'movie', 'show', 'video', 'artist', 'album'")
            ),
            0,
            0,
        ),
        Child::Season(s) => (
            format!(
                "SELECT id FROM items WHERE kind = 'season' AND index_number = ?2 AND ?3 = 0
                   AND parent_id IN ({})",
                top("'show'")
            ),
            s,
            0,
        ),
        Child::Episode(s, e) => (
            format!(
                "SELECT e.id FROM items e JOIN items s ON s.id = e.parent_id
                 WHERE e.kind = 'episode' AND e.index_number = ?3 AND s.kind = 'season'
                   AND s.index_number = ?2 AND s.parent_id IN ({})",
                top("'show'")
            ),
            s,
            e,
        ),
        // One track per album copy (two discs' track 3 share a ref: the first wins).
        Child::Track(n) => (
            format!(
                "SELECT min(id) FROM items WHERE kind = 'track' AND index_number = ?2 AND ?3 = 0
                   AND parent_id IN ({}) GROUP BY parent_id",
                top("'album'")
            ),
            n,
            0,
        ),
    };
    sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(&r.id)
        .bind(a)
        .bind(b)
        .fetch_all(conn)
        .await
}

pub fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// Stores an entry. `changed_at` `None` stamps it now, and always later than the stored one, so
/// a change made here wins even over a stamp from a server whose clock runs ahead.
async fn store(
    conn: &mut SqliteConnection,
    user: i64,
    key: &str,
    value: &str,
    changed_at: Option<i64>,
    deleted: bool,
    pending: bool,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO user_sync (user_id, key, value, changed_at, deleted, pending, seq)
         VALUES (?1, ?2, ?3,
            coalesce(?4, max(?7, coalesce((SELECT changed_at + 1 FROM user_sync WHERE user_id = ?1 AND key = ?2), 0))),
            ?5, ?6, (SELECT coalesce(max(seq), 0) + 1 FROM user_sync WHERE user_id = ?1))
         ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value,
            changed_at = excluded.changed_at, deleted = excluded.deleted,
            pending = excluded.pending, seq = excluded.seq",
    )
    .bind(user)
    .bind(key)
    .bind(value)
    .bind(changed_at)
    .bind(deleted)
    .bind(pending)
    .bind(now_ms())
    .execute(conn)
    .await?;
    Ok(())
}

/// Stamps `user`'s entry `key` with `value` (JSON) now.
pub async fn touch(
    conn: &mut SqliteConnection,
    user: i64,
    key: &str,
    value: &str,
    deleted: bool,
) -> Result<(), sqlx::Error> {
    store(conn, user, key, value, None, deleted, false).await
}

/// Tells `user`'s apps their data changed here, so they pass it on.
pub async fn changed(state: &AppState, user: i64) -> Result<(), sqlx::Error> {
    let sessions: Vec<i64> = sqlx::query_scalar("SELECT id FROM sessions WHERE user_id = ?")
        .bind(user)
        .fetch_all(&state.db)
        .await?;
    state.events.publish_to(&sessions, "me.synced", json!({}));
    Ok(())
}

// ---------- stamping what the API changed ----------

/// Stamps settings `names` (from [`COLUMNS`]) as `users` now holds them.
pub async fn stamp_settings(state: &AppState, user: i64, names: &[&str]) -> Result<(), ApiError> {
    let mut conn = state.db.acquire().await?;
    for name in names {
        let (_, expr) = COLUMNS
            .iter()
            .find(|(n, _)| n == name)
            .expect("a synced setting");
        let value: String = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT {expr} FROM users WHERE id = ?"
        )))
        .bind(user)
        .fetch_one(&mut *conn)
        .await?;
        touch(&mut conn, user, &format!("setting:{name}"), &value, false).await?;
    }
    drop(conn);
    Ok(changed(state, user).await?)
}

/// Stamps the photo: the stored JPEG, base64, or `null` without one.
pub async fn stamp_avatar(state: &AppState, user: i64) -> Result<(), ApiError> {
    let image: Option<Vec<u8>> =
        sqlx::query_scalar("SELECT image FROM user_avatars WHERE user_id = ?")
            .bind(user)
            .fetch_optional(&state.db)
            .await?;
    let value = json!(image.map(|i| STANDARD.encode(i))).to_string();
    touch(
        &mut *state.db.acquire().await?,
        user,
        "setting:avatar",
        &value,
        false,
    )
    .await?;
    Ok(changed(state, user).await?)
}

/// History of one title as an entry.
#[derive(Debug, Serialize, Deserialize)]
struct StateValue {
    position: f64,
    watched: bool,
    play_count: i64,
    last_played_at: Option<String>,
}

/// Stamps `user`'s history of `item` and of every playable item below it, and gives it to the
/// other copies of each title on this server.
pub async fn stamp_state(state: &AppState, user: i64, item: i64) -> Result<(), ApiError> {
    let mut tx = crate::db::begin_write(&state.db).await?;
    let rows: Vec<(String, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT ref, value FROM (
            SELECT {REF} AS ref,
                json_object('position', e.position, 'watched', json(CASE WHEN e.watched THEN 'true' ELSE 'false' END),
                            'play_count', e.play_count, 'last_played_at', e.last_played_at) AS value
            FROM user_item_state e {FAMILY}
            WHERE e.user_id = ?1 AND (i.id = ?2 OR i.parent_id = ?2 OR p.parent_id = ?2))
         WHERE ref IS NOT NULL"
    )))
    .bind(user)
    .bind(item)
    .fetch_all(&mut *tx)
    .await?;
    for (r, value) in &rows {
        touch(&mut tx, user, &format!("state:{r}"), value, false).await?;
        let parsed: StateValue = serde_json::from_str(value).map_err(anyhow::Error::from)?;
        apply_state(&mut tx, user, r, Some(&parsed)).await?;
    }
    tx.commit().await?;
    if !rows.is_empty() {
        changed(state, user).await?;
    }
    Ok(())
}

/// The refs of a playlist's items, in order (items without one left out).
async fn playlist_refs(
    conn: &mut SqliteConnection,
    playlist: i64,
) -> Result<Vec<String>, sqlx::Error> {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT ref FROM (SELECT {REF} AS ref, e.position, e.id FROM playlist_items e {FAMILY}
                          WHERE e.playlist_id = ?)
         WHERE ref IS NOT NULL ORDER BY position, id"
    )))
    .bind(playlist)
    .fetch_all(conn)
    .await
}

/// Stamps a playlist after a change: a manual one whole, Favorites and Later per title added or
/// removed. shortcut: smart playlists aren't synced; their rules name this server's library ids.
pub async fn stamp_playlist(state: &AppState, playlist: i64) -> Result<(), ApiError> {
    let mut tx = crate::db::begin_write(&state.db).await?;
    type Row = (i64, String, String, Option<String>, Option<String>);
    let row: Option<Row> = sqlx::query_as(
        "SELECT owner_id, kind, name, description, sync_id FROM playlists WHERE id = ?",
    )
    .bind(playlist)
    .fetch_optional(&mut *tx)
    .await?;
    let Some((owner, kind, name, description, Some(sync_id))) = row else {
        return Ok(());
    };
    let refs = playlist_refs(&mut tx, playlist).await?;
    match kind.as_str() {
        "manual" => {
            let key = format!("playlist:{sync_id}");
            // Titles of the last entry this server lacks stay in it, so editing here drops none.
            let previous: Option<String> = sqlx::query_scalar(
                "SELECT value FROM user_sync WHERE user_id = ? AND key = ? AND NOT deleted",
            )
            .bind(owner)
            .bind(&key)
            .fetch_optional(&mut *tx)
            .await?;
            let mut items = refs;
            let previous: Vec<String> = previous
                .and_then(|v| serde_json::from_str::<PlaylistValue>(&v).ok())
                .map(|p| p.items)
                .unwrap_or_default();
            for r in previous {
                if !items.contains(&r) && resolve(&mut tx, &r).await?.is_empty() {
                    items.push(r);
                }
            }
            let value = json!({ "name": name, "description": description, "items": items });
            touch(&mut tx, owner, &key, &value.to_string(), false).await?;
        }
        "favorites" | "later" => {
            let prefix = saved_prefix(&kind);
            let live: Vec<String> = sqlx::query_scalar(
                "SELECT substr(key, length(?2) + 1) FROM user_sync
                 WHERE user_id = ?1 AND substr(key, 1, length(?2)) = ?2 AND NOT deleted",
            )
            .bind(owner)
            .bind(prefix)
            .fetch_all(&mut *tx)
            .await?;
            for r in refs.iter().filter(|r| !live.contains(r)) {
                let value = json!({ "added_at": chrono::Utc::now().to_rfc3339() }).to_string();
                touch(&mut tx, owner, &format!("{prefix}{r}"), &value, false).await?;
            }
            for r in live.iter().filter(|r| !refs.contains(r)) {
                // A title this server lacks wasn't removed here.
                if !resolve(&mut tx, r).await?.is_empty() {
                    touch(&mut tx, owner, &format!("{prefix}{r}"), "null", true).await?;
                }
            }
        }
        _ => return Ok(()),
    }
    tx.commit().await?;
    Ok(changed(state, owner).await?)
}

/// Stamps a manual playlist's removal (before it's deleted).
pub async fn stamp_playlist_deleted(state: &AppState, playlist: i64) -> Result<(), ApiError> {
    let row: Option<(i64, String)> = sqlx::query_as(
        "SELECT owner_id, sync_id FROM playlists WHERE id = ? AND kind = 'manual' AND sync_id IS NOT NULL",
    )
    .bind(playlist)
    .fetch_optional(&state.db)
    .await?;
    let Some((owner, sync_id)) = row else {
        return Ok(());
    };
    touch(
        &mut *state.db.acquire().await?,
        owner,
        &format!("playlist:{sync_id}"),
        "null",
        true,
    )
    .await?;
    Ok(changed(state, owner).await?)
}

/// Forgets `user`'s history of every item of `kinds` (`movie`, `episode`, `track`…), stamping
/// each title's removal so their other servers forget it too. Returns how many rows went.
pub async fn forget_states(
    conn: &mut SqliteConnection,
    user: i64,
    kinds: &[&str],
) -> Result<u64, sqlx::Error> {
    let kinds = serde_json::to_string(kinds).expect("strings");
    let refs: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT ref FROM (SELECT {REF} AS ref FROM user_item_state e {FAMILY}
            WHERE e.user_id = ? AND i.kind IN (SELECT value FROM json_each(?)))
         WHERE ref IS NOT NULL"
    )))
    .bind(user)
    .bind(&kinds)
    .fetch_all(&mut *conn)
    .await?;
    for r in &refs {
        touch(conn, user, &format!("state:{r}"), "null", true).await?;
    }
    // Every copy of a title is of the same kind: they all go.
    sqlx::query(
        "DELETE FROM user_item_state WHERE user_id = ? AND item_id IN
            (SELECT id FROM items WHERE kind IN (SELECT value FROM json_each(?)))",
    )
    .bind(user)
    .bind(&kinds)
    .execute(&mut *conn)
    .await
    .map(|done| done.rows_affected())
}

/// Takes the items of `kinds` out of `user`'s Favorites (`playlist`), stamping each title's
/// removal. Nothing is sent to a listening service. Returns how many entries went.
pub async fn forget_favorites(
    conn: &mut SqliteConnection,
    user: i64,
    playlist: i64,
    kinds: &[&str],
) -> Result<u64, sqlx::Error> {
    let kinds = serde_json::to_string(kinds).expect("strings");
    let refs: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT DISTINCT ref FROM (SELECT {REF} AS ref FROM playlist_items e {FAMILY}
            WHERE e.playlist_id = ? AND i.kind IN (SELECT value FROM json_each(?)))
         WHERE ref IS NOT NULL"
    )))
    .bind(playlist)
    .bind(&kinds)
    .fetch_all(&mut *conn)
    .await?;
    for r in &refs {
        touch(conn, user, &format!("favorite:{r}"), "null", true).await?;
    }
    sqlx::query(
        "DELETE FROM playlist_items WHERE playlist_id = ? AND item_id IN
            (SELECT id FROM items WHERE kind IN (SELECT value FROM json_each(?)))",
    )
    .bind(playlist)
    .bind(&kinds)
    .execute(&mut *conn)
    .await
    .map(|done| done.rows_affected())
}

/// Deletes a playlist, stamping a manual one's removal.
pub async fn forget_playlist(
    conn: &mut SqliteConnection,
    playlist: i64,
) -> Result<(), sqlx::Error> {
    let row: Option<(i64, String)> = sqlx::query_as(
        "SELECT owner_id, sync_id FROM playlists WHERE id = ? AND kind = 'manual' AND sync_id IS NOT NULL",
    )
    .bind(playlist)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some((owner, sync_id)) = row {
        touch(conn, owner, &format!("playlist:{sync_id}"), "null", true).await?;
    }
    sqlx::query("DELETE FROM playlists WHERE id = ?")
        .bind(playlist)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

fn saved_prefix(kind: &str) -> &'static str {
    if kind == "favorites" {
        "favorite:"
    } else {
        "later:"
    }
}

// ---------- applying entries from elsewhere ----------

#[derive(Debug, Deserialize)]
struct PlaylistValue {
    name: String,
    description: Option<String>,
    items: Vec<String>,
}

fn bad(message: &str) -> ApiError {
    ApiError::BadRequest(message.into())
}

/// Applies entries from another server: each is kept only if newer than the one stored, then
/// applied to the account's data. Invalid, unknown and far-future entries are skipped. Returns how
/// many were kept.
pub async fn apply(state: &AppState, user: &User, entries: &[Entry]) -> Result<usize, ApiError> {
    let mut kept = 0;
    let mut tx = crate::db::begin_write(&state.db).await?;
    let limit = now_ms() + MAX_AHEAD_MS;
    for entry in entries {
        if entry.key.len() > MAX_KEY || !(0..=limit).contains(&entry.changed_at) {
            continue;
        }
        let stored: Option<i64> =
            sqlx::query_scalar("SELECT changed_at FROM user_sync WHERE user_id = ? AND key = ?")
                .bind(user.id)
                .bind(&entry.key)
                .fetch_optional(&mut *tx)
                .await?;
        if stored.is_some_and(|stored| stored >= entry.changed_at) {
            continue;
        }
        let value = if entry.deleted {
            &Value::Null
        } else {
            &entry.value
        };
        let resolved = match apply_one(&mut tx, user, &entry.key, value, entry.deleted).await {
            Ok(resolved) => resolved,
            Err(ApiError::BadRequest(reason)) => {
                tracing::debug!(key = entry.key, reason, "sync entry skipped");
                continue;
            }
            Err(e) => return Err(e),
        };
        store(
            &mut tx,
            user.id,
            &entry.key,
            &value.to_string(),
            Some(entry.changed_at),
            entry.deleted,
            !resolved,
        )
        .await?;
        kept += 1;
    }
    tx.commit().await?;
    if kept > 0 {
        changed(state, user.id).await?;
    }
    Ok(kept)
}

/// Applies one entry to the account's data: `Ok(false)` when it names titles this server lacks
/// (it waits), `BadRequest` when it isn't valid.
async fn apply_one(
    conn: &mut SqliteConnection,
    user: &User,
    key: &str,
    value: &Value,
    deleted: bool,
) -> Result<bool, ApiError> {
    if let Some(name) = key.strip_prefix("setting:") {
        if deleted {
            return Err(bad("settings aren't deleted"));
        }
        apply_setting(conn, user, name, value).await?;
        return Ok(true);
    }
    if let Some(uid) = key.strip_prefix("profile:") {
        crate::api::profiles::apply_entry(conn, user, uid, value, deleted).await?;
        return Ok(true);
    }
    apply_title(conn, user.id, key, value, deleted).await
}

/// Entries about titles and playlists (they need no more than the account's id).
async fn apply_title(
    conn: &mut SqliteConnection,
    user: i64,
    key: &str,
    value: &Value,
    deleted: bool,
) -> Result<bool, ApiError> {
    let (kind, rest) = key.split_once(':').ok_or_else(|| bad("unknown key"))?;
    match kind {
        "state" => {
            let parsed = if deleted {
                None
            } else {
                Some(checked_state(value)?)
            };
            parse_ref(rest).ok_or_else(|| bad("not a ref"))?;
            Ok(apply_state(conn, user, rest, parsed.as_ref()).await?)
        }
        "favorite" | "later" => {
            parse_ref(rest).ok_or_else(|| bad("not a ref"))?;
            let kind = if kind == "favorite" {
                "favorites"
            } else {
                "later"
            };
            Ok(apply_saved(conn, user, kind, rest, deleted).await?)
        }
        "playlist" => {
            let valid = !rest.is_empty()
                && rest.len() <= 64
                && rest.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-');
            if !valid {
                return Err(bad("not a playlist id"));
            }
            apply_playlist(conn, user, rest, value, deleted).await
        }
        _ => Err(bad("unknown key")),
    }
}

fn checked_state(value: &Value) -> Result<StateValue, ApiError> {
    let state: StateValue =
        serde_json::from_value(value.clone()).map_err(|_| bad("not a history entry"))?;
    let valid = state.position.is_finite()
        && state.position >= 0.0
        && (0..1_000_000).contains(&state.play_count)
        && state
            .last_played_at
            .as_deref()
            .is_none_or(|at| chrono::DateTime::parse_from_rfc3339(at).is_ok());
    valid
        .then_some(state)
        .ok_or_else(|| bad("not a history entry"))
}

/// Gives every copy of title `r` this history (`None`: forgets it). Whether any copy is here.
async fn apply_state(
    conn: &mut SqliteConnection,
    user: i64,
    r: &str,
    state: Option<&StateValue>,
) -> Result<bool, sqlx::Error> {
    let items = resolve(conn, r).await?;
    for item in &items {
        match state {
            Some(s) => {
                sqlx::query(
                    "INSERT INTO user_item_state (user_id, item_id, position, watched, play_count, last_played_at)
                     VALUES (?, ?, ?, ?, ?, ?)
                     ON CONFLICT (user_id, item_id) DO UPDATE SET position = excluded.position,
                        watched = excluded.watched, play_count = excluded.play_count,
                        last_played_at = excluded.last_played_at",
                )
                .bind(user)
                .bind(item)
                .bind(s.position)
                .bind(s.watched)
                .bind(s.play_count)
                .bind(&s.last_played_at)
                .execute(&mut *conn)
                .await?;
            }
            None => {
                sqlx::query("DELETE FROM user_item_state WHERE user_id = ? AND item_id = ?")
                    .bind(user)
                    .bind(item)
                    .execute(&mut *conn)
                    .await?;
            }
        }
    }
    Ok(!items.is_empty())
}

/// The id of `user`'s Favorites or Later, made if needed.
async fn builtin(conn: &mut SqliteConnection, user: i64, kind: &str) -> Result<i64, sqlx::Error> {
    let found: Option<i64> =
        sqlx::query_scalar("SELECT id FROM playlists WHERE owner_id = ? AND kind = ?")
            .bind(user)
            .bind(kind)
            .fetch_optional(&mut *conn)
            .await?;
    if let Some(id) = found {
        return Ok(id);
    }
    let name = if kind == "favorites" {
        "Favorites"
    } else {
        "Later"
    };
    create_playlist(
        conn,
        user,
        name,
        kind,
        &uuid::Uuid::new_v4().simple().to_string(),
    )
    .await
}

async fn create_playlist(
    conn: &mut SqliteConnection,
    owner: i64,
    name: &str,
    kind: &str,
    sync_id: &str,
) -> Result<i64, sqlx::Error> {
    let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO playlists (owner_id, name, kind, sync_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, {NOW}, {NOW}) RETURNING id"
    )))
    .bind(owner)
    .bind(name)
    .bind(kind)
    .bind(sync_id)
    .fetch_one(&mut *conn)
    .await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO playlist_members (playlist_id, user_id, role, seen_at) VALUES (?, ?, 'owner', {NOW_MS})"
    )))
    .bind(id)
    .bind(owner)
    .execute(&mut *conn)
    .await?;
    Ok(id)
}

const NOW_MS: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

/// Adds title `r` to Favorites or Later (one copy), or removes every copy. Whether it's here.
async fn apply_saved(
    conn: &mut SqliteConnection,
    user: i64,
    kind: &str,
    r: &str,
    deleted: bool,
) -> Result<bool, sqlx::Error> {
    let items = resolve(conn, r).await?;
    let Some(first) = items.first() else {
        // Nothing to remove here; something to add once the title is.
        return Ok(deleted);
    };
    let list = builtin(conn, user, kind).await?;
    let ids = json!(items).to_string();
    if deleted {
        sqlx::query(
            "DELETE FROM playlist_items WHERE playlist_id = ? AND item_id IN (SELECT value FROM json_each(?))",
        )
        .bind(list)
        .bind(ids)
        .execute(&mut *conn)
        .await?;
    } else {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT INTO playlist_items (playlist_id, item_id, position, added_by, added_at)
             SELECT ?1, ?2, coalesce((SELECT max(position) FROM playlist_items WHERE playlist_id = ?1), 0) + 1, ?3, {NOW_MS}
             WHERE NOT EXISTS (SELECT 1 FROM playlist_items WHERE playlist_id = ?1 AND item_id IN (SELECT value FROM json_each(?4)))"
        )))
        .bind(list)
        .bind(first)
        .bind(user)
        .bind(ids)
        .execute(&mut *conn)
        .await?;
    }
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE playlists SET updated_at = {NOW} WHERE id = ?"
    )))
    .bind(list)
    .execute(&mut *conn)
    .await?;
    Ok(true)
}

/// Makes `user`'s playlist `sync_id` what the entry says: name, description and titles in order.
/// Titles no ref names stay (after the others). Whether every title is here.
async fn apply_playlist(
    conn: &mut SqliteConnection,
    user: i64,
    sync_id: &str,
    value: &Value,
    deleted: bool,
) -> Result<bool, ApiError> {
    let found: Option<(i64, String)> =
        sqlx::query_as("SELECT id, kind FROM playlists WHERE owner_id = ? AND sync_id = ?")
            .bind(user)
            .bind(sync_id)
            .fetch_optional(&mut *conn)
            .await?;
    if found.as_ref().is_some_and(|(_, kind)| kind != "manual") {
        return Err(bad("only manual playlists are synced"));
    }
    if deleted {
        if let Some((id, _)) = found {
            sqlx::query("DELETE FROM playlists WHERE id = ?")
                .bind(id)
                .execute(&mut *conn)
                .await?;
        }
        return Ok(true);
    }
    let entry: PlaylistValue =
        serde_json::from_value(value.clone()).map_err(|_| bad("not a playlist"))?;
    let name = crate::api::playlists::check_name(&entry.name)?;
    let description = crate::api::playlists::check_description(entry.description.as_deref())?;
    if entry.items.len() > MAX_PLAYLIST_ITEMS || entry.items.iter().any(|r| parse_ref(r).is_none())
    {
        return Err(bad("not a playlist"));
    }
    let id = match found {
        Some((id, _)) => id,
        None => create_playlist(conn, user, &name, "manual", sync_id).await?,
    };
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE playlists SET name = ?, description = ?, updated_at = {NOW} WHERE id = ?"
    )))
    .bind(&name)
    .bind(&description)
    .bind(id)
    .execute(&mut *conn)
    .await?;
    let mut wanted: Vec<i64> = Vec::new();
    let mut complete = true;
    for r in &entry.items {
        match resolve(conn, r).await?.first() {
            Some(item) if !wanted.contains(item) => wanted.push(*item),
            Some(_) => {}
            None => complete = false,
        }
    }
    // (entry id, item id, has a ref) in the playlist's order.
    let current: Vec<(i64, i64, bool)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT e.id, e.item_id, ({REF}) IS NOT NULL FROM playlist_items e {FAMILY}
         WHERE e.playlist_id = ? ORDER BY e.position, e.id"
    )))
    .bind(id)
    .fetch_all(&mut *conn)
    .await?;
    for (entry_id, item, named) in &current {
        if *named && !wanted.contains(item) {
            sqlx::query("DELETE FROM playlist_items WHERE id = ?")
                .bind(entry_id)
                .execute(&mut *conn)
                .await?;
        }
    }
    for (position, item) in wanted.iter().enumerate() {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT INTO playlist_items (playlist_id, item_id, position, added_by, added_at)
             VALUES (?1, ?2, ?3, ?4, {NOW_MS})
             ON CONFLICT (playlist_id, item_id) DO UPDATE SET position = excluded.position"
        )))
        .bind(id)
        .bind(item)
        .bind(position as i64 + 1)
        .bind(user)
        .execute(&mut *conn)
        .await?;
    }
    let mut position = wanted.len() as i64;
    for (entry_id, _, named) in &current {
        if !named {
            position += 1;
            sqlx::query("UPDATE playlist_items SET position = ? WHERE id = ?")
                .bind(position)
                .bind(entry_id)
                .execute(&mut *conn)
                .await?;
        }
    }
    Ok(complete)
}

/// Applies a setting, checked as its own endpoint checks it.
async fn apply_setting(
    conn: &mut SqliteConnection,
    user: &User,
    name: &str,
    value: &Value,
) -> Result<(), ApiError> {
    let text = || -> Result<String, ApiError> {
        match value {
            Value::Null => Ok(String::new()),
            Value::String(s) => Ok(s.clone()),
            _ => Err(bad("expected text")),
        }
    };
    let json_column = |column: &str| format!("UPDATE users SET {column} = ? WHERE id = ?");
    match name {
        "audio_language" | "subtitle_language" | "spoken_language" | "content_language"
        | "email" | "subtitle_mode" => {
            let mut fields = crate::api::me::ProfileFields::default();
            match name {
                "audio_language" => fields.audio_language = Some(text()?),
                "subtitle_language" => fields.subtitle_language = Some(text()?),
                "spoken_language" => fields.spoken_language = Some(text()?),
                "content_language" => fields.content_language = Some(text()?),
                "email" => fields.email = Some(text()?),
                _ => {
                    fields.subtitle_mode = Some(
                        serde_json::from_value(value.clone())
                            .map_err(|_| bad("not a subtitle mode"))?,
                    )
                }
            }
            match crate::api::me::apply_profile(conn, user, fields).await {
                // Taken by another account here: the entry still travels; the column stays.
                Err(ApiError::Conflict(_)) => Ok(()),
                other => other,
            }
        }
        "advanced" | "share_activity" | "keep_finished_in_later" => {
            let on = value
                .as_bool()
                .ok_or_else(|| bad("expected true or false"))?;
            sqlx::query(sqlx::AssertSqlSafe(json_column(name)))
                .bind(on)
                .bind(user.id)
                .execute(conn)
                .await?;
            Ok(())
        }
        "equalizer" | "sidebar" | "notifications" => {
            let stored = match value {
                Value::Null => None,
                _ => Some(match name {
                    "equalizer" => {
                        let eq: crate::api::equalizer::Equalizer =
                            serde_json::from_value(value.clone())
                                .map_err(|_| bad("not an equalizer"))?;
                        crate::api::equalizer::validate(&eq)?;
                        serde_json::to_string(&eq).map_err(anyhow::Error::from)?
                    }
                    "sidebar" => {
                        let sidebar: crate::api::sidebar::Sidebar =
                            serde_json::from_value(value.clone())
                                .map_err(|_| bad("not a sidebar"))?;
                        crate::api::sidebar::validate(&sidebar)?;
                        serde_json::to_string(&sidebar).map_err(anyhow::Error::from)?
                    }
                    _ => {
                        let mut prefs: crate::notify::Prefs = serde_json::from_value(value.clone())
                            .map_err(|_| bad("not notification switches"))?;
                        // Switches this account may not have here (admin ones) are left out.
                        let admin = matches!(
                            user.role,
                            crate::auth::Role::Owner | crate::auth::Role::Admin
                        );
                        prefs.kinds.retain(|key, _| {
                            crate::notify::kind(key).is_some_and(|k| !k.admin || admin)
                        });
                        serde_json::to_string(&prefs).map_err(anyhow::Error::from)?
                    }
                }),
            };
            sqlx::query(sqlx::AssertSqlSafe(json_column(name)))
                .bind(stored)
                .bind(user.id)
                .execute(conn)
                .await?;
            Ok(())
        }
        "pin" => {
            // A profile's PIN is its holder's to set.
            if user.profile_of.is_some() {
                return Err(bad("a profile's PIN comes with its holder's data"));
            }
            let hash = match value {
                Value::Null => None,
                Value::String(h) if h.starts_with("$argon2") && h.len() <= 512 => Some(h),
                _ => return Err(bad("not a PIN hash")),
            };
            sqlx::query("UPDATE users SET pin_hash = ? WHERE id = ?")
                .bind(hash)
                .bind(user.id)
                .execute(conn)
                .await?;
            Ok(())
        }
        "avatar" => {
            match value {
                Value::Null => {
                    sqlx::query("DELETE FROM user_avatars WHERE user_id = ?")
                        .bind(user.id)
                        .execute(conn)
                        .await?;
                }
                Value::String(encoded) => {
                    let bytes = STANDARD.decode(encoded).map_err(|_| bad("not a photo"))?;
                    if bytes.len() > crate::api::avatars::MAX_UPLOAD {
                        return Err(bad("not a photo"));
                    }
                    let jpeg =
                        tokio::task::spawn_blocking(move || crate::api::avatars::process(&bytes))
                            .await
                            .map_err(|e| ApiError::Internal(e.into()))??;
                    crate::api::avatars::save(conn, user.id, jpeg).await?;
                }
                _ => return Err(bad("not a photo")),
            }
            Ok(())
        }
        _ if APP_SETTINGS.contains(&name) => {
            if value.to_string().len() > MAX_APP_SETTING {
                return Err(bad("too large"));
            }
            Ok(())
        }
        _ => Err(bad("unknown setting")),
    }
}

/// Applies entries that named titles this server didn't have, now that scans or matches may have
/// brought them.
pub async fn apply_pending(db: &SqlitePool) -> Result<(), ApiError> {
    let pending: Vec<(i64, String, String, bool)> =
        sqlx::query_as("SELECT user_id, key, value, deleted FROM user_sync WHERE pending = 1")
            .fetch_all(db)
            .await?;
    if pending.is_empty() {
        return Ok(());
    }
    let mut tx = crate::db::begin_write(db).await?;
    for (user, key, value, deleted) in pending {
        let value: Value = serde_json::from_str(&value).unwrap_or(Value::Null);
        match apply_title(&mut tx, user, &key, &value, deleted).await {
            Ok(true) => {
                sqlx::query("UPDATE user_sync SET pending = 0 WHERE user_id = ? AND key = ?")
                    .bind(user)
                    .bind(&key)
                    .execute(&mut *tx)
                    .await?;
            }
            Ok(false) => {}
            // It was valid when it came; a playlist made smart since, say: stop trying.
            Err(ApiError::BadRequest(_)) => {
                sqlx::query("UPDATE user_sync SET pending = 0 WHERE user_id = ? AND key = ?")
                    .bind(user)
                    .bind(&key)
                    .execute(&mut *tx)
                    .await?;
            }
            Err(e) => return Err(e),
        }
    }
    tx.commit().await?;
    Ok(())
}

/// `user`'s entries after `after`, at most a page, in order.
pub async fn read(db: &SqlitePool, user: i64, after: i64) -> Result<Vec<Entry>, ApiError> {
    let rows: Vec<(String, String, i64, bool, i64)> = sqlx::query_as(
        "SELECT key, value, changed_at, deleted, seq FROM user_sync
         WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ?",
    )
    .bind(user)
    .bind(after)
    .bind(PAGE)
    .fetch_all(db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|(key, value, changed_at, deleted, seq)| Entry {
            key,
            value: serde_json::from_str(&value).unwrap_or(Value::Null),
            changed_at,
            deleted,
            seq,
        })
        .collect())
}

/// The account, for applying settings.
pub async fn user(db: &SqlitePool, id: i64) -> Result<User, ApiError> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {USER_COLUMNS} FROM users WHERE id = ?"
    )))
    .bind(id)
    .fetch_one(db)
    .await?)
}

#[cfg(test)]
mod tests {
    use super::{Child, parse_ref};

    #[test]
    fn refs_are_read_as_the_apps_write_them() {
        let r = parse_ref("tmdb-603").unwrap();
        assert_eq!(
            (r.provider, r.id.as_str(), r.child),
            ("tmdb", "603", Child::None)
        );
        assert_eq!(
            parse_ref("thetvdb-81189~2e5").unwrap().child,
            Child::Episode(2, 5)
        );
        assert_eq!(
            parse_ref("thetvdb-81189~2").unwrap().child,
            Child::Season(2)
        );
        let track = parse_ref("mb-0f5e3a3c-aaaa~t3").unwrap();
        assert_eq!(
            (track.provider, track.child),
            ("musicbrainz", Child::Track(3))
        );
        assert_eq!(parse_ref("imdb-tt0133093").unwrap().provider, "imdb");
        for wrong in [
            "",
            "tmdb",
            "tmdb-",
            "foo-1",
            "tmdb-1~",
            "tmdb-1~x",
            "tmdb-1~2e",
            "tmdb-1~t3",
            "mb-1~2e3",
            "tmdb-1 OR 1",
            "s-key-12",
        ] {
            assert!(parse_ref(wrong).is_none(), "{wrong}");
        }
    }
}
