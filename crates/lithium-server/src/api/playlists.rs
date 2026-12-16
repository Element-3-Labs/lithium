//! Playlists: a person's own lists of media on this server, shareable with other people by role.
//!
//! Every endpoint checks the caller's role here, and a playlist the caller isn't a member of
//! answers `404`, as if it didn't exist. Items are always filtered by what the caller may see
//! (libraries and age), whoever added them.

use std::collections::{HashMap, HashSet};

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::api::items::{
    FILE_LENGTH, Item, Playable, PlayableQuery, RATING, item_select, item_select_with, visible_item,
};
use crate::auth::{CurrentUser, NOW};
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};
use crate::library::item_visible;

/// Roles, least to most: view (play), add, edit (remove, reorder), manage (rename, share), owner.
const ROLES: [&str; 5] = ["view", "add", "edit", "manage", "owner"];
/// Kinds of media a playlist may be limited to.
const KINDS: [&str; 5] = ["music", "movie", "episode", "video", "show"];
/// Most items one request may add (after albums, artists, shows and seasons are expanded).
const MAX_ADD: usize = 1000;
pub(crate) const MAX_NAME: usize = 100;
/// Now, to the millisecond: what's added and when it was seen compare on it.
const NOW_MS: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
const MAX_DESCRIPTION: usize = 1000;

fn rank(role: &str) -> usize {
    ROLES.iter().position(|r| *r == role).unwrap_or(0)
}

/// The kind of media an item counts as, for `allowed_kinds`; containers have none.
fn category(kind: &str) -> Option<&'static str> {
    match kind {
        "track" => Some("music"),
        "movie" => Some("movie"),
        "episode" => Some("episode"),
        "video" => Some("video"),
        _ => None,
    }
}

/// A playlist as its member sees it: their role and settings, how many items they can see,
/// how many others added since they last opened it, and up to four posters for its cover.
#[derive(Debug, Serialize, ToSchema)]
pub struct PlaylistSummary {
    pub id: i64,
    pub name: String,
    pub description: Option<String>,
    /// `manual`, `smart`, `favorites` or `later`.
    pub kind: String,
    pub owner_id: i64,
    pub owner_name: String,
    /// The caller's role: `owner`, `manage`, `edit`, `add` or `view`.
    pub role: String,
    /// Kinds it accepts (`music`, `movie`, `episode`, `video`); null accepts any.
    pub allowed_kinds: Option<Vec<String>>,
    pub item_count: i64,
    /// Items others added since the caller last opened it.
    pub unseen: i64,
    /// In the caller's sidebar.
    pub pinned: bool,
    /// On the caller's Home.
    pub on_home: bool,
    pub covers: Vec<String>,
    pub updated_at: String,
    /// What fills a smart playlist; null for the others.
    pub rules: Option<SmartRules>,
}

#[derive(sqlx::FromRow)]
struct SummaryRow {
    id: i64,
    name: String,
    description: Option<String>,
    kind: String,
    owner_id: i64,
    owner_name: String,
    role: String,
    allowed_kinds: Option<String>,
    item_count: i64,
    unseen: i64,
    pinned: bool,
    on_home: bool,
    updated_at: String,
    rules: Option<String>,
}

/// Someone a playlist is shared with (or its owner).
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct PlaylistMember {
    pub user_id: i64,
    pub name: String,
    pub avatar_url: Option<String>,
    pub role: String,
}

/// One entry of a playlist: the item, who added it and when.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct PlaylistEntry {
    pub entry_id: i64,
    pub added_by: Option<i64>,
    pub added_by_name: Option<String>,
    /// When it was added; null in a smart playlist.
    pub entry_added_at: Option<String>,
    #[serde(flatten)]
    #[sqlx(flatten)]
    pub item: Item,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Playlist {
    #[serde(flatten)]
    pub summary: PlaylistSummary,
    pub members: Vec<PlaylistMember>,
    pub entries: Vec<PlaylistEntry>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct NewPlaylist {
    pub name: String,
    pub description: Option<String>,
    /// Kinds it accepts; omitted or null accepts any.
    pub allowed_kinds: Option<Vec<String>>,
    /// Makes it a smart playlist, filled by these rules.
    pub rules: Option<SmartRules>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct PlaylistUpdate {
    pub name: Option<String>,
    pub description: Option<String>,
    /// Owner only: the kinds it accepts (one or more).
    pub allowed_kinds: Option<Vec<String>>,
    /// Owner only: accept any kind again.
    #[serde(default)]
    pub any_kind: bool,
    /// A smart playlist's new rules (edit).
    pub rules: Option<SmartRules>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct MySettings {
    pub pinned: Option<bool>,
    pub on_home: Option<bool>,
    /// Marks everything added so far as seen.
    #[serde(default)]
    pub seen: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct AddItems {
    /// Items to add; albums, artists, shows and seasons add their tracks or episodes.
    pub item_ids: Vec<i64>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Added {
    pub added: i64,
    /// Already in the playlist, so not added again.
    pub already: i64,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct Entries {
    pub entry_ids: Vec<i64>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct MemberInput {
    pub user_id: i64,
    /// `view`, `add`, `edit` or `manage`.
    pub role: String,
}

/// Someone on this server a playlist can be shared with.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct ShareCandidate {
    pub user_id: i64,
    pub name: String,
    pub avatar_url: Option<String>,
}

/// The playlist's kind and owner, if `current` is a member with at least `needed`; a
/// non-member gets `404` (it looks missing), a member without the role `403`.
pub(crate) struct Access {
    pub kind: String,
    pub owner_id: i64,
    pub role: String,
    pub allowed_kinds: Option<String>,
}

pub(crate) async fn access(
    state: &AppState,
    current: &CurrentUser,
    id: i64,
    needed: &str,
) -> Result<Access, ApiError> {
    let row: Option<(String, i64, String, Option<String>)> = sqlx::query_as(
        "SELECT p.kind, p.owner_id, m.role, p.allowed_kinds FROM playlists p
         JOIN playlist_members m ON m.playlist_id = p.id AND m.user_id = ?
         WHERE p.id = ?",
    )
    .bind(current.user.id)
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    let (kind, owner_id, role, allowed_kinds) = row.ok_or(ApiError::NotFound)?;
    if rank(&role) < rank(needed) {
        return Err(ApiError::Forbidden);
    }
    Ok(Access {
        kind,
        owner_id,
        role,
        allowed_kinds,
    })
}

fn changed(state: &AppState, id: i64) {
    state
        .events
        .publish("playlist.changed", serde_json::json!({ "id": id }));
}

pub(crate) async fn touch(state: &AppState, id: i64) -> Result<(), ApiError> {
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE playlists SET updated_at = {NOW} WHERE id = ?"
    )))
    .bind(id)
    .execute(&state.db)
    .await?;
    changed(state, id);
    crate::sync::stamp_playlist(state, id).await
}

pub(crate) fn check_name(name: &str) -> Result<String, ApiError> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > MAX_NAME {
        return Err(ApiError::BadRequest(format!(
            "name must be 1 to {MAX_NAME} characters"
        )));
    }
    Ok(name.to_owned())
}

pub(crate) fn check_description(description: Option<&str>) -> Result<Option<String>, ApiError> {
    let description = description.map(str::trim).filter(|d| !d.is_empty());
    if description.is_some_and(|d| d.chars().count() > MAX_DESCRIPTION) {
        return Err(ApiError::BadRequest(format!(
            "description must be at most {MAX_DESCRIPTION} characters"
        )));
    }
    Ok(description.map(str::to_owned))
}

/// Allowed kinds as stored: a JSON array of known kinds, never empty.
fn check_kinds(kinds: &[String]) -> Result<String, ApiError> {
    if kinds.is_empty() || kinds.iter().any(|k| !KINDS.contains(&k.as_str())) {
        return Err(ApiError::BadRequest(
            "allowed_kinds lists one or more of music, movie, episode, video".into(),
        ));
    }
    let mut kinds: Vec<&str> = kinds.iter().map(String::as_str).collect();
    kinds.sort_unstable();
    kinds.dedup();
    Ok(serde_json::to_string(&kinds).expect("strings serialize"))
}

fn parse_kinds(stored: Option<&str>) -> Option<Vec<String>> {
    stored.and_then(|k| serde_json::from_str(k).ok())
}

/// Avatar URL of `users` row `u`, as the user APIs build it.
const AVATAR: &str = "COALESCE((SELECT '/api/v1/users/' || a.user_id || '/avatar?v=' || a.version
     FROM user_avatars a WHERE a.user_id = u.id),
     CASE WHEN u.email IS NOT NULL THEN '/api/v1/users/' || u.id || '/avatar?v=gravatar' END)";

/// The caller's playlists (or only `id`), with counts as they see them.
async fn summaries(
    state: &AppState,
    current: &CurrentUser,
    id: Option<i64>,
) -> Result<Vec<PlaylistSummary>, ApiError> {
    let visible = item_visible("i", current);
    let rows: Vec<SummaryRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT p.id, p.name, p.description, p.kind, p.owner_id, o.display_name AS owner_name,
            m.role, p.allowed_kinds, m.pinned, m.on_home, p.updated_at, p.rules,
            (SELECT count(*) FROM playlist_items e JOIN items i ON i.id = e.item_id
             WHERE e.playlist_id = p.id AND {visible}) AS item_count,
            (SELECT count(*) FROM playlist_items e JOIN items i ON i.id = e.item_id
             WHERE e.playlist_id = p.id AND {visible} AND e.added_by IS NOT m.user_id
               AND e.added_at > coalesce(m.seen_at, '')) AS unseen
         FROM playlists p
         JOIN playlist_members m ON m.playlist_id = p.id AND m.user_id = ?1
         JOIN users o ON o.id = p.owner_id
         WHERE ?2 IS NULL OR p.id = ?2
         ORDER BY p.kind = 'favorites' DESC, p.kind = 'later' DESC, lower(p.name), p.id"
    )))
    .bind(current.user.id)
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let rules: Option<SmartRules> = row
            .rules
            .as_deref()
            .and_then(|r| serde_json::from_str(r).ok());
        let (covers, item_count) = match &rules {
            // A smart playlist's contents are worked out as it's read.
            Some(rules) if row.kind == "smart" => {
                let items: Vec<Item> = smart_rows(state, current, rules, "").await?;
                let count = items.len() as i64;
                (posters(items), count)
            }
            _ => (covers(state, current, row.id).await?, row.item_count),
        };
        out.push(PlaylistSummary {
            id: row.id,
            name: row.name,
            description: row.description,
            kind: row.kind,
            owner_id: row.owner_id,
            owner_name: row.owner_name,
            role: row.role,
            allowed_kinds: parse_kinds(row.allowed_kinds.as_deref()),
            item_count,
            unseen: row.unseen,
            pinned: row.pinned,
            on_home: row.on_home,
            covers,
            updated_at: row.updated_at,
            rules,
        });
    }
    Ok(out)
}

/// Up to four posters of the first items the caller can see: the playlist's cover.
// shortcut: one query per playlist; fine for a person's few dozen playlists, batch it if lists grow.
async fn covers(state: &AppState, current: &CurrentUser, id: i64) -> Result<Vec<String>, ApiError> {
    let items: Vec<Item> = sqlx::query_as(sqlx::AssertSqlSafe(item_select(&format!(
        "JOIN playlist_items e ON e.item_id = i.id WHERE e.playlist_id = ?2 AND {}
         ORDER BY e.position, e.id LIMIT 12",
        item_visible("i", current)
    ))))
    .bind(current.user.id)
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(posters(items))
}

/// Up to four distinct posters of `items`; a track or episode without its own picture shows its
/// album's or season's.
fn posters(items: Vec<Item>) -> Vec<String> {
    let mut posters: Vec<String> = Vec::new();
    let pictures = items.into_iter().filter_map(|i| {
        i.poster_url.or_else(|| {
            i.parent_id
                .map(|p| format!("/api/v1/items/{p}/images/poster?v=0"))
        })
    });
    for poster in pictures {
        if !posters.contains(&poster) {
            posters.push(poster);
        }
    }
    posters.truncate(4);
    posters
}

async fn summary(
    state: &AppState,
    current: &CurrentUser,
    id: i64,
) -> Result<PlaylistSummary, ApiError> {
    summaries(state, current, Some(id))
        .await?
        .pop()
        .ok_or(ApiError::NotFound)
}

/// The caller's playlists and the ones shared with them: Favorites and Later first, then by name.
#[utoipa::path(operation_id = "list_playlists", get, path = "/playlists", tag = "playlists",
    responses((status = 200, body = Vec<PlaylistSummary>)))]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<PlaylistSummary>>, ApiError> {
    Ok(Json(summaries(&state, &current, None).await?))
}

/// A new playlist, owned by the caller.
#[utoipa::path(operation_id = "create_playlist", post, path = "/playlists", tag = "playlists", request_body = NewPlaylist,
    responses((status = 201, body = PlaylistSummary), (status = 400, body = crate::error::Problem)))]
pub async fn create(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(input): ApiJson<NewPlaylist>,
) -> Result<(StatusCode, Json<PlaylistSummary>), ApiError> {
    let name = check_name(&input.name)?;
    let description = check_description(input.description.as_deref())?;
    let kinds = input
        .allowed_kinds
        .as_deref()
        .map(check_kinds)
        .transpose()?;
    let rules = input.rules.as_ref().map(check_rules).transpose()?;
    let kind = if rules.is_some() { "smart" } else { "manual" };
    let id = insert(
        &state,
        current.user.id,
        &name,
        description.as_deref(),
        kinds.as_deref(),
        kind,
        rules.as_deref(),
    )
    .await?;
    // The person's other open apps list it at once.
    changed(&state, id);
    crate::sync::stamp_playlist(&state, id).await?;
    Ok((
        StatusCode::CREATED,
        Json(summary(&state, &current, id).await?),
    ))
}

/// Creates a playlist and its owner's membership.
pub(crate) async fn insert(
    state: &AppState,
    owner: i64,
    name: &str,
    description: Option<&str>,
    allowed_kinds: Option<&str>,
    kind: &str,
    rules: Option<&str>,
) -> Result<i64, ApiError> {
    let mut tx = state.db.begin().await?;
    let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO playlists (owner_id, name, description, kind, allowed_kinds, rules, sync_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, {NOW}, {NOW}) RETURNING id"
    )))
    .bind(owner)
    .bind(name)
    .bind(description)
    .bind(kind)
    .bind(allowed_kinds)
    .bind(rules)
    .bind(uuid::Uuid::new_v4().simple().to_string())
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO playlist_members (playlist_id, user_id, role, seen_at) VALUES (?, ?, 'owner', {NOW_MS})"
    )))
    .bind(id)
    .bind(owner)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(id)
}

/// A playlist with its members and the entries the caller can see, in order.
#[utoipa::path(operation_id = "get_playlist", get, path = "/playlists/{id}", tag = "playlists",
    params(("id" = i64, Path, description = "Playlist id")),
    responses((status = 200, body = Playlist), (status = 404, body = crate::error::Problem)))]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Playlist>, ApiError> {
    let playlist = access(&state, &current, id, "view").await?;
    let members: Vec<PlaylistMember> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT u.id AS user_id, u.display_name AS name, {AVATAR} AS avatar_url, m.role
         FROM playlist_members m JOIN users u ON u.id = m.user_id
         WHERE m.playlist_id = ? ORDER BY m.role = 'owner' DESC, lower(u.display_name)"
    )))
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    let summary = summary(&state, &current, id).await?;
    if playlist.kind == "smart" {
        let entries = match &summary.rules {
            Some(rules) => smart_rows(&state, &current, rules, ", i.id AS entry_id, NULL AS added_by, NULL AS added_by_name, NULL AS entry_added_at").await?,
            None => Vec::new(),
        };
        return Ok(Json(Playlist {
            summary,
            members,
            entries,
        }));
    }
    let entries: Vec<PlaylistEntry> = sqlx::query_as(sqlx::AssertSqlSafe(item_select_with(
        ", e.id AS entry_id, e.added_by, u.display_name AS added_by_name, e.added_at AS entry_added_at",
        &format!(
            "JOIN playlist_items e ON e.item_id = i.id LEFT JOIN users u ON u.id = e.added_by
             WHERE e.playlist_id = ?2 AND {} ORDER BY e.position, e.id",
            item_visible("i", &current)
        ),
    )))
    .bind(current.user.id)
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(Playlist {
        summary,
        members,
        entries,
    }))
}

/// Renames or describes a playlist (manage); its allowed kinds are the owner's.
#[utoipa::path(operation_id = "update_playlist", patch, path = "/playlists/{id}", tag = "playlists",
    params(("id" = i64, Path, description = "Playlist id")), request_body = PlaylistUpdate,
    responses((status = 200, body = PlaylistSummary), (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn update(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(input): ApiJson<PlaylistUpdate>,
) -> Result<Json<PlaylistSummary>, ApiError> {
    // Rules are what a smart playlist's editors change; the rest is the managers'.
    let playlist = access(&state, &current, id, "edit").await?;
    let details = input.name.is_some()
        || input.description.is_some()
        || input.allowed_kinds.is_some()
        || input.any_kind;
    if details && rank(&playlist.role) < rank("manage") {
        return Err(ApiError::Forbidden);
    }
    if let Some(rules) = &input.rules {
        if playlist.kind != "smart" {
            return Err(ApiError::Conflict("only a smart playlist has rules".into()));
        }
        sqlx::query("UPDATE playlists SET rules = ? WHERE id = ?")
            .bind(check_rules(rules)?)
            .bind(id)
            .execute(&state.db)
            .await?;
    }
    if builtin(&playlist.kind)
        && (input.name.is_some() || input.allowed_kinds.is_some() || input.any_kind)
    {
        return Err(ApiError::Conflict(
            "Favorites and Later can't be renamed or limited".into(),
        ));
    }
    if (input.allowed_kinds.is_some() || input.any_kind) && playlist.role != "owner" {
        return Err(ApiError::Forbidden);
    }
    if let Some(name) = &input.name {
        sqlx::query("UPDATE playlists SET name = ? WHERE id = ?")
            .bind(check_name(name)?)
            .bind(id)
            .execute(&state.db)
            .await?;
    }
    if input.description.is_some() {
        sqlx::query("UPDATE playlists SET description = ? WHERE id = ?")
            .bind(check_description(input.description.as_deref())?)
            .bind(id)
            .execute(&state.db)
            .await?;
    }
    if input.any_kind || input.allowed_kinds.is_some() {
        let kinds = if input.any_kind {
            None
        } else {
            input
                .allowed_kinds
                .as_deref()
                .map(check_kinds)
                .transpose()?
        };
        sqlx::query("UPDATE playlists SET allowed_kinds = ? WHERE id = ?")
            .bind(kinds)
            .bind(id)
            .execute(&state.db)
            .await?;
    }
    touch(&state, id).await?;
    Ok(Json(summary(&state, &current, id).await?))
}

pub(crate) fn builtin(kind: &str) -> bool {
    kind == "favorites" || kind == "later"
}

/// Deletes a playlist (owner only; Favorites and Later can't be).
#[utoipa::path(operation_id = "delete_playlist", delete, path = "/playlists/{id}", tag = "playlists",
    params(("id" = i64, Path, description = "Playlist id")),
    responses((status = 204), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem),
        (status = 409, body = crate::error::Problem)))]
pub async fn delete(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    let playlist = access(&state, &current, id, "owner").await?;
    if builtin(&playlist.kind) {
        return Err(ApiError::Conflict(
            "Favorites and Later can't be deleted".into(),
        ));
    }
    crate::sync::stamp_playlist_deleted(&state, id).await?;
    sqlx::query("DELETE FROM playlists WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    changed(&state, id);
    Ok(StatusCode::NO_CONTENT)
}

/// The caller's own settings for a playlist: in their sidebar, on their Home, seen.
#[utoipa::path(operation_id = "update_my_playlist_settings", patch, path = "/playlists/{id}/me", tag = "playlists",
    params(("id" = i64, Path, description = "Playlist id")), request_body = MySettings,
    responses((status = 200, body = PlaylistSummary), (status = 404, body = crate::error::Problem)))]
pub async fn update_me(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(input): ApiJson<MySettings>,
) -> Result<Json<PlaylistSummary>, ApiError> {
    access(&state, &current, id, "view").await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE playlist_members SET pinned = coalesce(?, pinned), on_home = coalesce(?, on_home),
            seen_at = CASE WHEN ? THEN {NOW_MS} ELSE seen_at END
         WHERE playlist_id = ? AND user_id = ?"
    )))
    .bind(input.pinned)
    .bind(input.on_home)
    .bind(input.seen)
    .bind(id)
    .bind(current.user.id)
    .execute(&state.db)
    .await?;
    Ok(Json(summary(&state, &current, id).await?))
}

/// The tracks, movies, episodes and videos `ids` stand for, in order, all visible to `current`:
/// an album or artist gives its tracks, a show or season its episodes. Unknown or hidden ids `404`.
pub(crate) async fn leaves(
    state: &AppState,
    current: &CurrentUser,
    ids: &[i64],
) -> Result<Vec<(i64, String)>, ApiError> {
    let mut out: Vec<(i64, String)> = Vec::new();
    let mut seen = HashSet::new();
    for &id in ids {
        visible_item(state, current, id).await?;
        let rows: Vec<(i64, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT i.id, i.kind FROM items i LEFT JOIN items p ON p.id = i.parent_id
             WHERE i.kind IN ('track', 'movie', 'episode', 'video')
               AND (i.id = ?1 OR i.parent_id = ?1 OR p.parent_id = ?1) AND {}
             ORDER BY p.year IS NULL, p.year, p.index_number, p.sort_title,
                      i.index_number IS NULL, i.index_number, i.sort_title, i.id",
            item_visible("i", current)
        )))
        .bind(id)
        .fetch_all(&state.db)
        .await?;
        for row in rows {
            if seen.insert(row.0) {
                out.push(row);
            }
        }
        if out.len() > MAX_ADD {
            return Err(ApiError::BadRequest(format!(
                "at most {MAX_ADD} items can be added at once"
            )));
        }
    }
    Ok(out)
}

/// Adds items at the end (add). Albums, artists, shows and seasons add their tracks or
/// episodes; what's already there is skipped; a kind the playlist doesn't accept is refused (422).
#[utoipa::path(operation_id = "add_playlist_items", post, path = "/playlists/{id}/items", tag = "playlists",
    params(("id" = i64, Path, description = "Playlist id")), request_body = AddItems,
    responses((status = 200, body = Added), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem),
        (status = 409, body = crate::error::Problem), (status = 422, body = crate::error::Problem)))]
pub async fn add_items(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(input): ApiJson<AddItems>,
) -> Result<Json<Added>, ApiError> {
    let playlist = access(&state, &current, id, "add").await?;
    if playlist.kind == "smart" {
        return Err(ApiError::Conflict(
            "a smart playlist fills itself from its rules".into(),
        ));
    }
    let leaves = leaves(&state, &current, &input.item_ids).await?;
    if leaves.is_empty() {
        return Err(ApiError::Rejected(
            StatusCode::UNPROCESSABLE_ENTITY,
            "there's nothing to play in it".into(),
        ));
    }
    if let Some(allowed) = parse_kinds(playlist.allowed_kinds.as_deref())
        && let Some((_, kind)) = leaves
            .iter()
            .find(|(_, k)| !category(k).is_some_and(|c| allowed.iter().any(|a| a == c)))
    {
        return Err(ApiError::Rejected(
            StatusCode::UNPROCESSABLE_ENTITY,
            format!(
                "this playlist only takes {}; not {kind}s",
                allowed.join(", ")
            ),
        ));
    }
    let added = append(&state, id, current.user.id, leaves.iter().map(|(i, _)| *i)).await?;
    if playlist.kind == "favorites" {
        let items: Vec<i64> = leaves.iter().map(|(i, _)| *i).collect();
        crate::scrobble::loved(&state, current.user.id, &items, true).await?;
    }
    touch(&state, id).await?;
    Ok(Json(Added {
        added,
        already: leaves.len() as i64 - added,
    }))
}

/// Appends `items` that aren't in the playlist yet; how many were added.
pub(crate) async fn append(
    state: &AppState,
    id: i64,
    by: i64,
    items: impl Iterator<Item = i64>,
) -> Result<i64, ApiError> {
    let mut tx = state.db.begin().await?;
    let mut position: i64 = sqlx::query_scalar(
        "SELECT coalesce(max(position), 0) FROM playlist_items WHERE playlist_id = ?",
    )
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    let mut added = 0;
    for item in items {
        position += 1;
        added += sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT OR IGNORE INTO playlist_items (playlist_id, item_id, position, added_by, added_at)
             VALUES (?, ?, ?, ?, {NOW_MS})"
        )))
        .bind(id)
        .bind(item)
        .bind(position)
        .bind(by)
        .execute(&mut *tx)
        .await?
        .rows_affected() as i64;
    }
    tx.commit().await?;
    Ok(added)
}

/// Puts the playlist's entries of `items` first, in that order, and its other entries after them
/// in the order they had; whether anything moved.
pub(crate) async fn follow_order(
    state: &AppState,
    id: i64,
    items: &[i64],
) -> Result<bool, ApiError> {
    let mut tx = state.db.begin().await?;
    let entries: Vec<(i64, i64, i64)> = sqlx::query_as(
        "SELECT id, item_id, position FROM playlist_items WHERE playlist_id = ? ORDER BY position, id",
    )
    .bind(id)
    .fetch_all(&mut *tx)
    .await?;
    let rank: HashMap<i64, usize> = items.iter().enumerate().map(|(n, i)| (*i, n)).collect();
    let mut ordered = entries.clone();
    // Stable: entries not in `items` keep their order, after the ones that are.
    ordered.sort_by_key(|(_, item, _)| rank.get(item).copied().unwrap_or(usize::MAX));
    let mut moved = false;
    for (n, (entry, _, position)) in ordered.iter().enumerate() {
        let to = n as i64 + 1;
        if *position != to {
            moved = true;
            sqlx::query("UPDATE playlist_items SET position = ? WHERE id = ?")
                .bind(to)
                .bind(entry)
                .execute(&mut *tx)
                .await?;
        }
    }
    tx.commit().await?;
    Ok(moved)
}

/// Removes entries (edit).
#[utoipa::path(operation_id = "remove_playlist_items", delete, path = "/playlists/{id}/items", tag = "playlists",
    params(("id" = i64, Path, description = "Playlist id")), request_body = Entries,
    responses((status = 204), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn remove_items(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(input): ApiJson<Entries>,
) -> Result<StatusCode, ApiError> {
    let playlist = access(&state, &current, id, "edit").await?;
    let favorites = playlist.kind == "favorites";
    refuse_smart(playlist)?;
    for entry in &input.entry_ids {
        if favorites {
            let item: Option<i64> = sqlx::query_scalar(
                "SELECT item_id FROM playlist_items WHERE id = ? AND playlist_id = ?",
            )
            .bind(entry)
            .bind(id)
            .fetch_optional(&state.db)
            .await?;
            crate::scrobble::loved(
                &state,
                current.user.id,
                &item.into_iter().collect::<Vec<_>>(),
                false,
            )
            .await?;
        }
        sqlx::query("DELETE FROM playlist_items WHERE id = ? AND playlist_id = ?")
            .bind(entry)
            .bind(id)
            .execute(&state.db)
            .await?;
    }
    touch(&state, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Puts the entries the caller can see in this order (edit). Entries hidden from them keep
/// their places: the listed ones are laid into the places they held.
#[utoipa::path(operation_id = "reorder_playlist", put, path = "/playlists/{id}/order", tag = "playlists",
    params(("id" = i64, Path, description = "Playlist id")), request_body = Entries,
    responses((status = 204), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem)))]
pub async fn reorder(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(input): ApiJson<Entries>,
) -> Result<StatusCode, ApiError> {
    refuse_smart(access(&state, &current, id, "edit").await?)?;
    let visible: Vec<(i64, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT e.id, e.position FROM playlist_items e JOIN items i ON i.id = e.item_id
         WHERE e.playlist_id = ? AND {} ORDER BY e.position, e.id",
        item_visible("i", &current)
    )))
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    let known: HashSet<i64> = visible.iter().map(|(e, _)| *e).collect();
    let listed: HashSet<i64> = input.entry_ids.iter().copied().collect();
    if listed != known || listed.len() != input.entry_ids.len() {
        return Err(ApiError::BadRequest(
            "entry_ids must list every entry of the playlist once".into(),
        ));
    }
    let mut tx = state.db.begin().await?;
    for (entry, (_, position)) in input.entry_ids.iter().zip(&visible) {
        sqlx::query("UPDATE playlist_items SET position = ? WHERE id = ?")
            .bind(position)
            .bind(entry)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    touch(&state, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// The playlist's tracks, movies, episodes and videos the caller can see, to queue, in its order
/// or shuffled.
#[utoipa::path(operation_id = "playlist_playable", get, path = "/playlists/{id}/playable", tag = "playlists",
    params(("id" = i64, Path, description = "Playlist id"), PlayableQuery),
    responses((status = 200, body = Vec<Playable>), (status = 404, body = crate::error::Problem)))]
pub async fn playable(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiQuery(query): ApiQuery<PlayableQuery>,
) -> Result<Json<Vec<Playable>>, ApiError> {
    let playlist = access(&state, &current, id, "view").await?;
    let album_columns =
        ", al.title AS album, al.id AS album_id, ar.title AS artist, ar.id AS artist_id";
    if playlist.kind == "smart" {
        let rules: Option<String> = sqlx::query_scalar("SELECT rules FROM playlists WHERE id = ?")
            .bind(id)
            .fetch_one(&state.db)
            .await?;
        let Some(mut rules) = rules.and_then(|r| serde_json::from_str::<SmartRules>(&r).ok())
        else {
            return Ok(Json(Vec::new()));
        };
        if query.shuffle {
            rules.sort = "random".into();
        }
        return Ok(Json(
            smart_rows(&state, &current, &rules, album_columns).await?,
        ));
    }
    let order = if query.shuffle {
        "random()"
    } else {
        "e.position, e.id"
    };
    let rows = sqlx::query_as(sqlx::AssertSqlSafe(item_select_with(
        ", al.title AS album, al.id AS album_id, ar.title AS artist, ar.id AS artist_id",
        &format!(
            "JOIN playlist_items e ON e.item_id = i.id
             LEFT JOIN items al ON al.id = i.parent_id AND al.kind = 'album'
             LEFT JOIN items ar ON ar.id = al.parent_id AND ar.kind = 'artist'
             WHERE e.playlist_id = ?2 AND {} ORDER BY {order}",
            item_visible("i", &current)
        ),
    )))
    .bind(current.user.id)
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(rows))
}

/// People on this server the playlist can be shared with (manage): local accounts not in it yet.
#[utoipa::path(operation_id = "playlist_share_candidates", get, path = "/playlists/{id}/candidates", tag = "playlists",
    params(("id" = i64, Path, description = "Playlist id")),
    responses((status = 200, body = Vec<ShareCandidate>), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn candidates(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Vec<ShareCandidate>>, ApiError> {
    let playlist = access(&state, &current, id, "manage").await?;
    if builtin(&playlist.kind) {
        return Ok(Json(Vec::new()));
    }
    Ok(Json(
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT u.id AS user_id, u.display_name AS name, {AVATAR} AS avatar_url FROM users u
             WHERE u.kind = 'local'
               AND NOT EXISTS (SELECT 1 FROM playlist_members m WHERE m.playlist_id = ? AND m.user_id = u.id)
             ORDER BY lower(u.display_name)"
        )))
        .bind(id)
        .fetch_all(&state.db)
        .await?,
    ))
}

/// Shares the playlist with someone, or changes their role (manage). The owner's role stays.
#[utoipa::path(operation_id = "set_playlist_member", put, path = "/playlists/{id}/members", tag = "playlists",
    params(("id" = i64, Path, description = "Playlist id")), request_body = MemberInput,
    responses((status = 204), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem), (status = 409, body = crate::error::Problem)))]
pub async fn set_member(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(input): ApiJson<MemberInput>,
) -> Result<StatusCode, ApiError> {
    let playlist = access(&state, &current, id, "manage").await?;
    if builtin(&playlist.kind) {
        return Err(ApiError::Conflict("Favorites and Later stay yours".into()));
    }
    if !["view", "add", "edit", "manage"].contains(&input.role.as_str()) {
        return Err(ApiError::BadRequest(
            "role is view, add, edit or manage".into(),
        ));
    }
    if input.user_id == playlist.owner_id {
        return Err(ApiError::Conflict("the owner's role can't change".into()));
    }
    let exists: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM users WHERE id = ? AND kind = 'local')")
            .bind(input.user_id)
            .fetch_one(&state.db)
            .await?;
    if !exists {
        return Err(ApiError::BadRequest(
            "there's no such person on this server".into(),
        ));
    }
    let member: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM playlist_members WHERE playlist_id = ? AND user_id = ?)",
    )
    .bind(id)
    .bind(input.user_id)
    .fetch_one(&state.db)
    .await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO playlist_members (playlist_id, user_id, role, seen_at) VALUES (?, ?, ?, {NOW_MS})
         ON CONFLICT (playlist_id, user_id) DO UPDATE SET role = excluded.role"
    )))
    .bind(id)
    .bind(input.user_id)
    .bind(&input.role)
    .execute(&state.db)
    .await?;
    changed(&state, id);
    if !member {
        crate::notify::sources::playlist_shared(&state, id, input.user_id).await;
    }
    Ok(StatusCode::NO_CONTENT)
}

/// Stops sharing with someone (manage), or leaves the playlist (anyone but the owner, for themselves).
#[utoipa::path(operation_id = "remove_playlist_member", delete, path = "/playlists/{id}/members/{user_id}", tag = "playlists",
    params(("id" = i64, Path, description = "Playlist id"), ("user_id" = i64, Path, description = "Member")),
    responses((status = 204), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem),
        (status = 409, body = crate::error::Problem)))]
pub async fn remove_member(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath((id, user_id)): ApiPath<(i64, i64)>,
) -> Result<StatusCode, ApiError> {
    let needed = if user_id == current.user.id {
        "view"
    } else {
        "manage"
    };
    let playlist = access(&state, &current, id, needed).await?;
    if user_id == playlist.owner_id {
        return Err(ApiError::Conflict(
            "the owner can't leave; delete the playlist instead".into(),
        ));
    }
    sqlx::query("DELETE FROM playlist_members WHERE playlist_id = ? AND user_id = ?")
        .bind(id)
        .bind(user_id)
        .execute(&state.db)
        .await?;
    changed(&state, id);
    Ok(StatusCode::NO_CONTENT)
}

fn refuse_smart(playlist: Access) -> Result<Access, ApiError> {
    if playlist.kind == "smart" {
        return Err(ApiError::Conflict(
            "a smart playlist fills itself from its rules".into(),
        ));
    }
    Ok(playlist)
}

/// What fills a smart playlist. Lists left empty don't filter.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct SmartRules {
    /// One or more of `music`, `movie`, `episode`, `video`.
    pub kinds: Vec<String>,
    /// Only these libraries.
    #[serde(default)]
    pub libraries: Vec<i64>,
    /// Any of these genres (an episode's or track's are its show's or album's).
    #[serde(default)]
    pub genres: Vec<String>,
    pub year_from: Option<i64>,
    pub year_to: Option<i64>,
    /// Added to the server in the last this many days.
    pub added_within_days: Option<i64>,
    /// Only what the person hasn't watched or played.
    #[serde(default)]
    pub unwatched: bool,
    /// At least this rating, out of 10.
    pub min_rating: Option<f64>,
    /// At most this long.
    pub max_length_minutes: Option<i64>,
    /// `added` (newest first), `title`, `year` (newest first), `rating` (best first) or `random`.
    #[serde(default = "default_sort")]
    pub sort: String,
    /// At most this many, 1 to 500.
    #[serde(default = "default_limit")]
    pub limit: i64,
}

fn default_sort() -> String {
    "added".into()
}
fn default_limit() -> i64 {
    100
}

const SORTS: [&str; 5] = ["added", "title", "year", "rating", "random"];
const MAX_SMART: i64 = 500;

/// Validates rules and returns them as stored.
pub(crate) fn check_rules(rules: &SmartRules) -> Result<String, ApiError> {
    let bad = |what: &str| Err(ApiError::BadRequest(format!("rules: {what}")));
    if rules.kinds.is_empty() || rules.kinds.iter().any(|k| !KINDS.contains(&k.as_str())) {
        return bad("kinds lists one or more of music, movie, episode, video, show");
    }
    if rules.libraries.len() > 50
        || rules.genres.len() > 20
        || rules.genres.iter().any(|g| g.is_empty() || g.len() > 100)
    {
        return bad("up to 50 libraries and 20 genres");
    }
    let year = |y: Option<i64>| y.is_none_or(|y| (0..=3000).contains(&y));
    if !year(rules.year_from)
        || !year(rules.year_to)
        || matches!((rules.year_from, rules.year_to), (Some(a), Some(b)) if a > b)
    {
        return bad("years run from year_from to year_to");
    }
    if rules
        .added_within_days
        .is_some_and(|d| !(1..=36500).contains(&d))
        || rules.min_rating.is_some_and(|r| !(0.0..=10.0).contains(&r))
        || rules
            .max_length_minutes
            .is_some_and(|m| !(1..=10000).contains(&m))
    {
        return bad("added_within_days 1–36500, min_rating 0–10, max_length_minutes 1–10000");
    }
    if !SORTS.contains(&rules.sort.as_str()) || !(1..=MAX_SMART).contains(&rules.limit) {
        return bad("sort is added, title, year, rating or random; limit 1–500");
    }
    Ok(serde_json::to_string(rules).expect("rules serialize"))
}

/// A value bound into a smart playlist's query.
enum Bound {
    Int(i64),
    Real(f64),
    Text(String),
}

/// The `FROM … WHERE … ORDER BY … LIMIT` of a smart playlist (after [`item_select_with`]), and
/// its values bound from `?2` on. Every value from the rules is bound, never written into the SQL.
fn smart_sql(rules: &SmartRules, current: &CurrentUser) -> (String, Vec<Bound>) {
    let mut binds = Vec::new();
    let mut param = |value: Bound| {
        binds.push(value);
        format!("?{}", binds.len() + 1)
    };
    let kinds: Vec<&str> = rules
        .kinds
        .iter()
        .filter_map(|k| match k.as_str() {
            "music" => Some("'track'"),
            "movie" => Some("'movie'"),
            "episode" => Some("'episode'"),
            "video" => Some("'video'"),
            "show" => Some("'show'"),
            _ => None,
        })
        .collect();
    let mut conditions = vec![
        format!("i.kind IN ({})", kinds.join(", ")),
        item_visible("i", current),
    ];
    if !rules.libraries.is_empty() {
        let list: Vec<String> = rules
            .libraries
            .iter()
            .map(|l| param(Bound::Int(*l)))
            .collect();
        conditions.push(format!("i.library_id IN ({})", list.join(", ")));
    }
    if !rules.genres.is_empty() {
        let list: Vec<String> = rules
            .genres
            .iter()
            .map(|g| param(Bound::Text(g.clone())))
            .collect();
        conditions.push(format!(
            "EXISTS (SELECT 1 FROM json_each(coalesce(nullif(i.genres, '[]'), nullif(p.genres, '[]'), nullif(gp.genres, '[]'), '[]')) g
             WHERE g.value IN ({}))",
            list.join(", ")
        ));
    }
    if let Some(year) = rules.year_from {
        conditions.push(format!(
            "coalesce(i.year, p.year, gp.year) >= {}",
            param(Bound::Int(year))
        ));
    }
    if let Some(year) = rules.year_to {
        conditions.push(format!(
            "coalesce(i.year, p.year, gp.year) <= {}",
            param(Bound::Int(year))
        ));
    }
    if let Some(days) = rules.added_within_days {
        conditions.push(format!(
            "julianday(i.added_at) >= julianday('now') - {}",
            param(Bound::Int(days))
        ));
    }
    if rules.unwatched {
        conditions.push("NOT coalesce(s.watched, 0)".into());
    }
    if let Some(rating) = rules.min_rating {
        // An episode or track rates as its show or album.
        let parent = RATING.replace(
            "i.scores",
            "coalesce(nullif(i.scores, '[]'), nullif(p.scores, '[]'), gp.scores)",
        );
        conditions.push(format!("{parent} * 10 >= {}", param(Bound::Real(rating))));
    }
    if let Some(minutes) = rules.max_length_minutes {
        conditions.push(format!(
            "coalesce({FILE_LENGTH}, i.runtime * 60) <= {}",
            param(Bound::Int(minutes * 60))
        ));
    }
    let order = match rules.sort.as_str() {
        "title" => "i.sort_title, i.id".to_owned(),
        "year" => "coalesce(i.year, p.year, gp.year) DESC NULLS LAST, i.sort_title".to_owned(),
        "rating" => format!("{RATING} DESC NULLS LAST, i.sort_title"),
        "random" => "random()".to_owned(),
        _ => "i.added_at DESC, i.id DESC".to_owned(),
    };
    (
        format!(
            "LEFT JOIN items p ON p.id = i.parent_id LEFT JOIN items gp ON gp.id = p.parent_id
             LEFT JOIN items al ON al.id = i.parent_id AND al.kind = 'album'
             LEFT JOIN items ar ON ar.id = al.parent_id AND ar.kind = 'artist'
             WHERE {} ORDER BY {order} LIMIT {}",
            conditions.join(" AND "),
            rules.limit.clamp(1, MAX_SMART),
        ),
        binds,
    )
}

/// A smart playlist's items as `T` (an [`Item`] with `extra` columns), as the caller may see them.
pub(crate) async fn smart_rows<T>(
    state: &AppState,
    current: &CurrentUser,
    rules: &SmartRules,
    extra: &str,
) -> Result<Vec<T>, ApiError>
where
    T: Send + Unpin + for<'r> sqlx::FromRow<'r, sqlx::sqlite::SqliteRow>,
{
    let (rest, binds) = smart_sql(rules, current);
    let sql = item_select_with(extra, &rest);
    let mut query = sqlx::query_as::<_, T>(sqlx::AssertSqlSafe(sql)).bind(current.user.id);
    for bound in binds {
        query = match bound {
            Bound::Int(v) => query.bind(v),
            Bound::Real(v) => query.bind(v),
            Bound::Text(v) => query.bind(v),
        };
    }
    Ok(query.fetch_all(&state.db).await?)
}

/// How many titles rules give, and the first ones: the smart playlist editor's live answer.
#[derive(Debug, Serialize, ToSchema)]
pub struct SmartPreview {
    pub count: i64,
    pub items: Vec<Item>,
}

/// What rules would fill a smart playlist with, for the caller (the first 12, and how many).
#[utoipa::path(operation_id = "preview_smart_playlist", post, path = "/playlists/smart/preview", tag = "playlists", request_body = SmartRules,
    responses((status = 200, body = SmartPreview), (status = 400, body = crate::error::Problem)))]
pub async fn preview(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(rules): ApiJson<SmartRules>,
) -> Result<Json<SmartPreview>, ApiError> {
    check_rules(&rules)?;
    let mut items: Vec<Item> = smart_rows(&state, &current, &rules, "").await?;
    let count = items.len() as i64;
    items.truncate(12);
    Ok(Json(SmartPreview { count, items }))
}

/// A playlist shown on Home, with its first titles the caller can see.
#[derive(Debug, Serialize, ToSchema)]
pub struct HomePlaylist {
    pub id: i64,
    pub name: String,
    pub kind: String,
    pub items: Vec<Item>,
}

/// The caller's playlists they show on Home (by name), each with titles `offset..offset + limit`.
pub(crate) async fn home_rows(
    state: &AppState,
    current: &CurrentUser,
    limit: i64,
    offset: i64,
) -> Result<Vec<HomePlaylist>, ApiError> {
    let shown: Vec<(i64, String, String, Option<String>)> = sqlx::query_as(
        "SELECT p.id, p.name, p.kind, p.rules FROM playlists p
         JOIN playlist_members m ON m.playlist_id = p.id AND m.user_id = ? AND m.on_home
         ORDER BY lower(p.name), p.id",
    )
    .bind(current.user.id)
    .fetch_all(&state.db)
    .await?;
    let mut rows = Vec::with_capacity(shown.len());
    for (id, name, kind, rules) in shown {
        let items: Vec<Item> = match rules
            .as_deref()
            .and_then(|r| serde_json::from_str::<SmartRules>(r).ok())
        {
            Some(mut rules) if kind == "smart" => {
                rules.limit = (offset + limit).min(rules.limit);
                smart_rows(state, current, &rules, "")
                    .await?
                    .into_iter()
                    .skip(offset as usize)
                    .collect()
            }
            _ => {
                sqlx::query_as(sqlx::AssertSqlSafe(item_select(&format!(
                    "JOIN playlist_items e ON e.item_id = i.id WHERE e.playlist_id = ?2 AND {}
                 ORDER BY e.position, e.id LIMIT ?3 OFFSET ?4",
                    item_visible("i", current)
                ))))
                .bind(current.user.id)
                .bind(id)
                .bind(limit)
                .bind(offset)
                .fetch_all(&state.db)
                .await?
            }
        };
        if !items.is_empty() {
            rows.push(HomePlaylist {
                id,
                name,
                kind,
                items,
            });
        }
    }
    Ok(rows)
}

/// An item in Favorites or Later, and its entry (to remove it).
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct BuiltinEntry {
    pub item_id: i64,
    pub entry_id: i64,
}

/// The caller's Favorites or Later, and what's in it (by item, to show and toggle).
#[derive(Debug, Serialize, ToSchema)]
pub struct BuiltinPlaylist {
    #[serde(flatten)]
    pub summary: PlaylistSummary,
    pub entries: Vec<BuiltinEntry>,
}

/// The id of `user`'s Favorites or Later (`kind`), made the first time it's asked for.
pub(crate) async fn builtin_id(state: &AppState, user: i64, kind: &str) -> Result<i64, ApiError> {
    let find = || {
        sqlx::query_scalar::<_, i64>("SELECT id FROM playlists WHERE owner_id = ? AND kind = ?")
            .bind(user)
            .bind(kind)
            .fetch_optional(&state.db)
    };
    if let Some(id) = find().await? {
        return Ok(id);
    }
    let name = if kind == "favorites" {
        "Favorites"
    } else {
        "Later"
    };
    match insert(state, user, name, None, None, kind, None).await {
        Ok(id) => Ok(id),
        // Asked for twice at once: the other request made it.
        Err(_) => find().await?.ok_or(ApiError::NotFound),
    }
}

/// The caller's Favorites or Later (`favorites` or `later`), made the first time it's asked for:
/// always theirs, never shared, renamed or deleted, and it takes any kind.
#[utoipa::path(operation_id = "builtin_playlist", get, path = "/playlists/builtin/{kind}", tag = "playlists",
    params(("kind" = String, Path, description = "`favorites` or `later`")),
    responses((status = 200, body = BuiltinPlaylist), (status = 404, body = crate::error::Problem)))]
pub async fn builtin_playlist(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(kind): ApiPath<String>,
) -> Result<Json<BuiltinPlaylist>, ApiError> {
    if !builtin(&kind) {
        return Err(ApiError::NotFound);
    }
    let id = builtin_id(&state, current.user.id, &kind).await?;
    let entries = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT e.item_id, e.id AS entry_id FROM playlist_items e JOIN items i ON i.id = e.item_id
         WHERE e.playlist_id = ? AND {} ORDER BY e.position, e.id",
        item_visible("i", &current)
    )))
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(BuiltinPlaylist {
        summary: summary(&state, &current, id).await?,
        entries,
    }))
}

/// `user` finished `item` (or everything under it, marked watched): it leaves their Later, unless
/// they keep finished titles there.
pub(crate) async fn finished(
    state: &AppState,
    user: &crate::auth::User,
    item: i64,
) -> Result<(), ApiError> {
    if user.keep_finished_in_later {
        return Ok(());
    }
    let later: Option<i64> =
        sqlx::query_scalar("SELECT id FROM playlists WHERE owner_id = ? AND kind = 'later'")
            .bind(user.id)
            .fetch_optional(&state.db)
            .await?;
    let Some(later) = later else { return Ok(()) };
    let removed = sqlx::query(
        "DELETE FROM playlist_items WHERE playlist_id = ?1 AND item_id IN (
            SELECT d.id FROM items d
            WHERE d.id = ?2 OR d.parent_id = ?2 OR d.parent_id IN (SELECT id FROM items WHERE parent_id = ?2))",
    )
    .bind(later)
    .bind(item)
    .execute(&state.db)
    .await?
    .rows_affected();
    if removed > 0 {
        touch(state, later).await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{category, check_kinds, rank};

    #[test]
    fn roles_are_ordered_and_kinds_checked() {
        assert!(rank("view") < rank("add") && rank("add") < rank("edit"));
        assert!(rank("edit") < rank("manage") && rank("manage") < rank("owner"));
        assert_eq!(category("track"), Some("music"));
        assert_eq!(category("album"), None);
        assert_eq!(
            check_kinds(&["video".into(), "music".into(), "music".into()]).unwrap(),
            r#"["music","video"]"#
        );
        assert!(check_kinds(&[]).is_err());
        assert!(check_kinds(&["games".into()]).is_err());
    }
}
