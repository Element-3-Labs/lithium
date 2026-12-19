//! Finding items across every library a user can see: by title (search) and by the ids metadata
//! providers give them (lookup). Apps connected to several servers use both to show one page per
//! title, whichever servers have it.

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use super::items::{Item, PERSON_PHOTO_URL, item_select, item_select_with};
use crate::AppState;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiQuery};
use crate::library::{ItemKind, item_visible};

const DEFAULT_LIMIT: i64 = 40;
const MAX_LIMIT: i64 = 100;

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct SearchQuery {
    /// Case-insensitive title search.
    pub q: String,
    /// At most this many results (default 40, at most 100).
    pub limit: Option<i64>,
    /// Results to skip, for the next page (default 0).
    pub offset: Option<i64>,
    /// Only items of this kind, at any level: `album` and `track` find albums and songs by their
    /// own titles. Without it, top-level items of every kind.
    pub kind: Option<ItemKind>,
    /// Only items from this year on (inclusive); items without a year are left out.
    pub year_from: Option<i64>,
    /// Only items up to this year (inclusive); items without a year are left out.
    pub year_to: Option<i64>,
}

/// Movies, shows, artists and other top-level items whose title contains `q`, in every library
/// the user can see, or items of one `kind` (albums and songs too); optionally within years.
/// Titles starting with `q` come first.
#[utoipa::path(
    get,
    path = "/search",
    tag = "items",
    params(SearchQuery),
    responses((status = 200, body = Vec<Item>))
)]
pub async fn search(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<SearchQuery>,
) -> Result<Json<Vec<Item>>, ApiError> {
    let q = query.q.trim().to_lowercase();
    if q.is_empty() {
        return Ok(Json(Vec::new()));
    }
    if let (Some(from), Some(to)) = (query.year_from, query.year_to)
        && from > to
    {
        return Err(ApiError::BadRequest(
            "year_from must not be after year_to".into(),
        ));
    }
    let limit = query.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let offset = query.offset.unwrap_or(0).max(0);
    let visible = item_visible("i", &current);
    // A song's album and artist, an album's artist: what its row names and links.
    let music = ", CASE i.kind WHEN 'track' THEN p.title END AS album_title,
        CASE i.kind WHEN 'track' THEN g.id WHEN 'album' THEN p.id END AS artist_id,
        CASE i.kind WHEN 'track' THEN g.title WHEN 'album' THEN p.title END AS artist_name";
    let items = sqlx::query_as(sqlx::AssertSqlSafe(item_select_with(
        music,
        &format!(
            "LEFT JOIN items p ON p.id = i.parent_id LEFT JOIN items g ON g.id = p.parent_id
             WHERE (CASE WHEN ?5 IS NULL THEN i.parent_id IS NULL ELSE i.kind = ?5 END)
               AND (?6 IS NULL OR i.year >= ?6) AND (?7 IS NULL OR i.year <= ?7)
               AND instr(lower(i.title), ?2) > 0 AND {visible}
             ORDER BY instr(lower(i.title), ?2) > 1, i.sort_title, i.year, i.id LIMIT ?3 OFFSET ?4"
        ),
    )))
    .bind(current.user.id)
    .bind(&q)
    .bind(limit)
    .bind(offset)
    .bind(query.kind)
    .bind(query.year_from)
    .bind(query.year_to)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(items))
}

/// Provider ids to look items up by; an item matches when any given id matches.
#[derive(Debug, Deserialize, IntoParams, ToSchema)]
#[into_params(parameter_in = Query)]
pub struct LookupQuery {
    pub tmdb: Option<String>,
    pub imdb: Option<String>,
    pub thetvdb: Option<String>,
    pub tvmaze: Option<String>,
    pub musicbrainz: Option<String>,
    /// Only items of this kind (`movie`, `show`, …).
    pub kind: Option<String>,
}

/// Items the user can see that carry one of the given provider ids: the same title on this server.
#[utoipa::path(
    get,
    path = "/items/lookup",
    operation_id = "lookup_items",
    tag = "items",
    params(LookupQuery),
    responses((status = 200, body = Vec<Item>))
)]
pub async fn lookup(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<LookupQuery>,
) -> Result<Json<Vec<Item>>, ApiError> {
    let ids = provider_ids(&query);
    if ids.is_empty() {
        return Ok(Json(Vec::new()));
    }
    let any = any_id(&ids, 3);
    let visible = item_visible("i", &current);
    let sql = item_select(&format!(
        "WHERE ({any}) AND (?2 IS NULL OR i.kind = ?2) AND {visible}
         ORDER BY i.library_id, i.id LIMIT {MAX_LIMIT}"
    ));
    let mut statement = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(current.user.id)
        .bind(&query.kind);
    for (_, id) in &ids {
        statement = statement.bind(*id);
    }
    Ok(Json(statement.fetch_all(&state.db).await?))
}

/// The non-empty provider ids of a lookup.
fn provider_ids(query: &LookupQuery) -> Vec<(&'static str, &str)> {
    [
        ("tmdb", &query.tmdb),
        ("imdb", &query.imdb),
        ("thetvdb", &query.thetvdb),
        ("tvmaze", &query.tvmaze),
        ("musicbrainz", &query.musicbrainz),
    ]
    .into_iter()
    .filter_map(|(provider, id)| {
        let id = id.as_deref()?.trim();
        (!id.is_empty()).then_some((provider, id))
    })
    .collect()
}

/// SQL matching item `i` on any of `ids`. Provider names are fixed; the ids are bound from `?first` on.
fn any_id(ids: &[(&str, &str)], first: usize) -> String {
    ids.iter()
        .enumerate()
        .map(|(n, (provider, _))| {
            format!(
                "json_extract(i.external_ids, '$.{provider}') = ?{}",
                n + first
            )
        })
        .collect::<Vec<_>>()
        .join(" OR ")
}

/// The most titles `POST /items/present` checks at once.
const MAX_PRESENT: usize = 1000;

#[derive(Debug, Deserialize, ToSchema)]
pub struct PresentRequest {
    /// Up to 1000 titles, each with a kind and provider ids.
    pub titles: Vec<LookupQuery>,
}

/// Whether the user can see each title (same rules as lookup), in the order asked.
#[utoipa::path(
    post,
    path = "/items/present",
    operation_id = "present_items",
    tag = "items",
    request_body = PresentRequest,
    responses((status = 200, body = Vec<bool>), (status = 400, body = crate::error::Problem))
)]
pub async fn present(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<PresentRequest>,
) -> Result<Json<Vec<bool>>, ApiError> {
    if body.titles.len() > MAX_PRESENT {
        return Err(ApiError::BadRequest(format!(
            "at most {MAX_PRESENT} titles at once"
        )));
    }
    let visible = item_visible("i", &current);
    let mut out = Vec::with_capacity(body.titles.len());
    for title in &body.titles {
        let ids = provider_ids(title);
        if ids.is_empty() {
            out.push(false);
            continue;
        }
        let sql = format!(
            // Titles (top level): what the provider-id indexes cover.
            "SELECT EXISTS (SELECT 1 FROM items i WHERE ({}) AND i.parent_id IS NULL AND (?1 IS NULL OR i.kind = ?1) AND {visible})",
            any_id(&ids, 2)
        );
        let mut statement =
            sqlx::query_scalar::<_, bool>(sqlx::AssertSqlSafe(sql)).bind(&title.kind);
        for (_, id) in &ids {
            statement = statement.bind(*id);
        }
        out.push(statement.fetch_one(&state.db).await?);
    }
    Ok(Json(out))
}

/// How the user has a title.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum Presence {
    /// Not in any library they can see.
    None,
    /// In a streaming library, its first check still running.
    Checking,
    /// In a streaming library, with a playable release.
    Stream,
    /// In a folder library: their own copy (it wins over a stream).
    Here,
    /// Their own copy or a stream, and they have watched it.
    Watched,
}

/// How the user has each title, in the order asked: watched, their own copy, a stream, or nothing. Same
/// rules as `POST /items/present`, which only says yes or no.
#[utoipa::path(
    post,
    path = "/items/presence",
    operation_id = "items_presence",
    tag = "items",
    request_body = PresentRequest,
    responses((status = 200, body = Vec<Presence>), (status = 400, body = crate::error::Problem))
)]
pub async fn presence(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<PresentRequest>,
) -> Result<Json<Vec<Presence>>, ApiError> {
    if body.titles.len() > MAX_PRESENT {
        return Err(ApiError::BadRequest(format!(
            "at most {MAX_PRESENT} titles at once"
        )));
    }
    let visible = item_visible("i", &current);
    let mut out = Vec::with_capacity(body.titles.len());
    for title in &body.titles {
        let ids = provider_ids(title);
        if ids.is_empty() {
            out.push(Presence::None);
            continue;
        }
        let sql = format!(
            // Visible streaming titles have a release, or their first check is running.
            "SELECT coalesce(max(CASE WHEN l.source = 'folders' THEN 3 WHEN a.state = 'pending' THEN 1
                ELSE 2 END), 0),
                coalesce(max(CASE WHEN a.state = 'pending' THEN 0 ELSE {watched} END), 0)
             FROM items i JOIN libraries l ON l.id = i.library_id
             LEFT JOIN availability a ON a.item_id = i.id
             LEFT JOIN user_item_state s ON s.item_id = i.id AND s.user_id = {user}
             WHERE ({}) AND i.parent_id IS NULL AND (?1 IS NULL OR i.kind = ?1) AND {visible}",
            any_id(&ids, 2),
            user = current.user.id,
            watched = crate::api::items::watched_sql(&current.user.id.to_string()),
        );
        let mut statement =
            sqlx::query_as::<_, (i64, bool)>(sqlx::AssertSqlSafe(sql)).bind(&title.kind);
        for (_, id) in &ids {
            statement = statement.bind(*id);
        }
        out.push(match statement.fetch_one(&state.db).await? {
            (2.., true) => Presence::Watched,
            (3, _) => Presence::Here,
            (2, _) => Presence::Stream,
            (1, _) => Presence::Checking,
            _ => Presence::None,
        });
    }
    Ok(Json(out))
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct EverythingQuery {
    /// Case-insensitive title or name search.
    pub q: String,
    /// At most this many items, and as many people (default 20, at most 100).
    pub limit: Option<i64>,
}

/// An item of any kind, with what places it: the artist and album of a track, the show and code
/// of an episode.
#[derive(Debug, Serialize, ToSchema)]
pub struct SearchHit {
    pub item: Item,
    /// e.g. `Muse · Origin of Symmetry`, `Breaking Bad · S05E14`; null for top-level titles.
    pub context: Option<String>,
}

/// A person seen in at least one title the caller can see.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct SearchPerson {
    pub id: i64,
    pub name: String,
    pub photo_url: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Everything {
    pub items: Vec<SearchHit>,
    pub people: Vec<SearchPerson>,
}

#[derive(sqlx::FromRow)]
struct FoundRow {
    #[sqlx(flatten)]
    item: Item,
    parent_title: Option<String>,
    parent_index: Option<i64>,
    grand_title: Option<String>,
}

/// The line that places an item: `Artist · Album` for a track, `Show · S02E03` for an episode,
/// `Show` for a season, `Artist` for an album.
fn context(
    kind: ItemKind,
    index: Option<i64>,
    parent: Option<&str>,
    parent_index: Option<i64>,
    grand: Option<&str>,
) -> Option<String> {
    match kind {
        ItemKind::Episode => {
            let code = match (parent_index, index) {
                (Some(s), Some(e)) => Some(format!("S{s:02}E{e:02}")),
                _ => None,
            };
            let parts: Vec<String> = [grand.map(str::to_owned), code]
                .into_iter()
                .flatten()
                .collect();
            (!parts.is_empty()).then(|| parts.join(" · "))
        }
        ItemKind::Track => {
            let parts: Vec<&str> = [grand, parent].into_iter().flatten().collect();
            (!parts.is_empty()).then(|| parts.join(" · "))
        }
        _ => parent.map(str::to_owned),
    }
}

/// Everything whose title or name contains `q`: items of every kind the user can see (top-level
/// titles first), with what places them, and the people seen in them.
#[utoipa::path(
    get,
    path = "/search/everything",
    operation_id = "search_everything",
    tag = "items",
    params(EverythingQuery),
    responses((status = 200, body = Everything))
)]
pub async fn everything(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiQuery(query): ApiQuery<EverythingQuery>,
) -> Result<Json<Everything>, ApiError> {
    let q = query.q.trim().to_lowercase();
    if q.is_empty() {
        return Ok(Json(Everything {
            items: Vec::new(),
            people: Vec::new(),
        }));
    }
    let limit = query.limit.unwrap_or(20).clamp(1, MAX_LIMIT);
    let visible = item_visible("i", &current);
    let rows: Vec<FoundRow> = sqlx::query_as(sqlx::AssertSqlSafe(item_select_with(
        ", p.title AS parent_title, p.index_number AS parent_index, g.title AS grand_title",
        &format!(
            "LEFT JOIN items p ON p.id = i.parent_id LEFT JOIN items g ON g.id = p.parent_id
             WHERE instr(lower(i.title), ?2) > 0 AND {visible}
             ORDER BY i.parent_id IS NOT NULL, instr(lower(i.title), ?2) > 1, i.sort_title, i.id LIMIT ?3"
        ),
    )))
    .bind(current.user.id)
    .bind(&q)
    .bind(limit)
    .fetch_all(&state.db)
    .await?;
    let items = rows
        .into_iter()
        .map(|r| SearchHit {
            context: context(
                r.item.kind,
                r.item.index_number,
                r.parent_title.as_deref(),
                r.parent_index,
                r.grand_title.as_deref(),
            ),
            item: r.item,
        })
        .collect();
    let people = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT p.id, p.name, {PERSON_PHOTO_URL} AS photo_url FROM people p
         WHERE instr(lower(p.name), ?1) > 0
           AND EXISTS (SELECT 1 FROM item_credits c JOIN items i ON i.id = c.item_id WHERE c.person_id = p.id AND {visible})
         ORDER BY instr(lower(p.name), ?1) > 1, p.sort_name LIMIT ?2"
    )))
    .bind(&q)
    .bind(limit)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(Everything { items, people }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn context_places_tracks_episodes_and_albums() {
        assert_eq!(
            context(
                ItemKind::Track,
                Some(3),
                Some("Origin of Symmetry"),
                Some(1),
                Some("Muse")
            )
            .as_deref(),
            Some("Muse · Origin of Symmetry")
        );
        assert_eq!(
            context(
                ItemKind::Episode,
                Some(14),
                Some("Season 5"),
                Some(5),
                Some("Breaking Bad")
            )
            .as_deref(),
            Some("Breaking Bad · S05E14")
        );
        assert_eq!(
            context(ItemKind::Album, None, Some("Muse"), None, None).as_deref(),
            Some("Muse")
        );
        assert_eq!(context(ItemKind::Movie, None, None, None, None), None);
    }
}
