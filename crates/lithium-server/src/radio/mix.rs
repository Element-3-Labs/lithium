//! Radios ("mixes"): endless music picked from the listener's music libraries by rules. The app
//! plays ordinary tracks and asks for the next ones ([`next_tracks`]) as its queue runs low.

use std::collections::HashSet;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::api::items::{MUSIC_GENRES, Playable, image_file, item_select_with};
use crate::auth::CurrentUser;
use crate::error::ApiError;
use crate::library::item_visible;

/// Tracks one call of [`next_tracks`] gives.
pub const BATCH: usize = 10;
/// No artist twice in this many tracks in a row.
const SPACING: usize = 3;
/// Candidates drawn in SQL, among which the batch is taken.
const POOL: i64 = 200;
/// Most track ids an app may send as just played.
pub const MAX_EXCLUDE: usize = 500;
const DEFAULT_DISCOVERY: i64 = 30;
/// "Not lately": not played in this many days.
const LATELY_DAYS: i64 = 90;
/// Similar artists are asked again after this long; a failed ask, after an hour.
const SIMILAR_DAYS: i64 = 30;

/// Which plays count: any, never played, or played before but not in the last 90 days.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Played {
    #[default]
    Any,
    Never,
    NotLately,
}

/// What a radio plays. Lists left empty don't filter.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct MixRules {
    /// Music libraries it draws from; empty: every music library the listener can see.
    #[serde(default)]
    pub libraries: Vec<i64>,
    /// Any of these genres (a track without its own has its album's, else its artist's).
    #[serde(default)]
    pub genres: Vec<String>,
    pub year_from: Option<i64>,
    pub year_to: Option<i64>,
    /// Only the listener's favorites (the track, its album or its artist).
    #[serde(default)]
    pub favorites_only: bool,
    /// At least this own rating (0–10) of the listener, on the track or its album.
    pub min_own_rating: Option<f64>,
    #[serde(default)]
    pub played: Played,
    /// Artists, albums or tracks it starts from: their artists, similar artists, and music of
    /// their genres within 5 years.
    #[serde(default)]
    pub seeds: Vec<i64>,
    /// Artists, albums or tracks whose sound it follows (sonic analysis): the songs that sound
    /// most like them, drifting with what just played. Without analyzed songs, it plays as seeds.
    #[serde(default)]
    pub sound: Vec<i64>,
    /// 0 (familiar: what the listener plays most) to 100 (new to them).
    #[serde(default = "default_discovery")]
    pub discovery: i64,
}

fn default_discovery() -> i64 {
    DEFAULT_DISCOVERY
}

impl Default for MixRules {
    fn default() -> Self {
        Self {
            libraries: Vec::new(),
            genres: Vec::new(),
            year_from: None,
            year_to: None,
            favorites_only: false,
            min_own_rating: None,
            played: Played::Any,
            seeds: Vec::new(),
            sound: Vec::new(),
            discovery: DEFAULT_DISCOVERY,
        }
    }
}

impl MixRules {
    /// 400 unless every value is in range.
    pub fn check(&self) -> Result<(), ApiError> {
        let bad = |what: &str| Err(ApiError::BadRequest(format!("rules: {what}")));
        if self.libraries.len() > 50
            || self.genres.len() > 20
            || self
                .genres
                .iter()
                .any(|g| g.trim().is_empty() || g.chars().count() > 100)
            || self.seeds.len() > 20
            || self.sound.len() > 20
        {
            return bad(
                "up to 50 libraries, 20 genres of 1–100 characters, 20 seeds and 20 sounds",
            );
        }
        let year = |y: Option<i64>| y.is_none_or(|y| (0..=3000).contains(&y));
        if !year(self.year_from)
            || !year(self.year_to)
            || matches!((self.year_from, self.year_to), (Some(a), Some(b)) if a > b)
        {
            return bad("years run from year_from to year_to, 0–3000");
        }
        if self
            .min_own_rating
            .is_some_and(|r| !(0.0..=10.0).contains(&r))
        {
            return bad("min_own_rating is 0–10");
        }
        if !(0..=100).contains(&self.discovery) {
            return bad("discovery is 0–100");
        }
        Ok(())
    }
}

/// A value bound into a radio's query, from `?2` on (`?1` is the listener).
#[derive(Clone)]
enum Bound {
    Int(i64),
    Real(f64),
    Text(String),
}

/// A track's genres: its own, else its album's, else its artist's (`i`, `al`, `ar`).
const GENRES: &str =
    "coalesce(nullif(i.genres, '[]'), nullif(al.genres, '[]'), nullif(ar.genres, '[]'), '[]')";
const YEAR: &str = "coalesce(i.year, al.year)";
/// The track, its album or its artist is in the listener's Favorites.
const FAVORITE: &str =
    "EXISTS (SELECT 1 FROM playlist_items fi JOIN playlists fp ON fp.id = fi.playlist_id
    WHERE fp.owner_id = ?1 AND fp.kind = 'favorites' AND fi.item_id IN (i.id, al.id, ar.id))";
/// The listener's own rating of the track, else of its album.
const OWN_RATING: &str = "(SELECT max(r.rating) FROM user_ratings r
    WHERE r.user_id = ?1 AND r.item_id IN (i.id, al.id))";
/// How much the listener played each artist.
const ARTIST_PLAYS: &str = "WITH ap AS (
    SELECT pal.parent_id AS artist_id, sum(u.play_count) AS plays FROM user_item_state u
    JOIN items pt ON pt.id = u.item_id AND pt.kind = 'track' JOIN items pal ON pal.id = pt.parent_id
    WHERE u.user_id = ?1 GROUP BY pal.parent_id)";
const JOINS: &str = "FROM items i
    LEFT JOIN user_item_state s ON s.item_id = i.id AND s.user_id = ?1
    LEFT JOIN items al ON al.id = i.parent_id AND al.kind = 'album'
    LEFT JOIN items ar ON ar.id = al.parent_id AND ar.kind = 'artist'
    LEFT JOIN ap ON ap.artist_id = ar.id";

/// The tracks rules allow, as SQL over [`JOINS`]; `boost` weighs the seeds' artists up.
/// Every bound value must be used by the SQL it goes with.
#[derive(Clone)]
struct Pool {
    conditions: Vec<String>,
    binds: Vec<Bound>,
    boost: String,
}

impl Pool {
    fn param(&mut self, value: Bound) -> String {
        self.binds.push(value);
        format!("?{}", self.binds.len() + 1)
    }

    /// A weighted random order for the dial at `discovery` (0–100): `u / w`, so heavier tracks
    /// come first more often (SQLite here has no `ln` or `pow` for an exact draw).
    fn weighted_order(&mut self, discovery: i64) -> String {
        let dial = self.param(Bound::Real(discovery as f64 / 100.0));
        let familiar = format!(
            "(min(coalesce(s.play_count, 0), 10) / 10.0 + {FAVORITE} + coalesce({OWN_RATING}, 0) / 10.0)"
        );
        let new = "((coalesce(s.play_count, 0) = 0) + 1.0 / (1 + coalesce(ap.plays, 0) / 5.0))";
        format!(
            "ORDER BY ((random() & 4294967295) + 1) / 4294967296.0
                 / ((1 + 4 * (1 - {dial}) * {familiar} + 4 * {dial} * {new}) * {})",
            self.boost
        )
    }

    fn sql(&self, select: &str, extra: &str, order: &str, limit: i64) -> String {
        let mut conditions = self.conditions.join(" AND ");
        if !extra.is_empty() {
            conditions = format!("{conditions} AND {extra}");
        }
        format!("{ARTIST_PLAYS} SELECT {select} {JOINS} WHERE {conditions} {order} LIMIT {limit}")
    }

    fn query<T>(
        &self,
        sql: &str,
        user: i64,
    ) -> sqlx::query::QueryAs<'static, sqlx::Sqlite, T, sqlx::sqlite::SqliteArguments>
    where
        T: for<'r> sqlx::FromRow<'r, sqlx::sqlite::SqliteRow>,
    {
        // Built by `sql`: constants and `?n` placeholders, every rule value bound.
        let mut query = sqlx::query_as::<_, T>(sqlx::AssertSqlSafe(sql)).bind(user);
        for bound in &self.binds {
            query = match bound {
                Bound::Int(v) => query.bind(*v),
                Bound::Real(v) => query.bind(*v),
                Bound::Text(v) => query.bind(v.clone()),
            };
        }
        query
    }
}

fn json_list<T: Serialize>(list: &[T]) -> Bound {
    Bound::Text(serde_json::to_string(list).expect("a list serializes"))
}

/// What seeds add: their artists (and similar ones), and their genres with a year to stay near.
#[derive(Default)]
struct Seeds {
    artists: Vec<i64>,
    near: Vec<(Vec<String>, Option<i64>)>,
}

/// A seed's kind, its artist, genres and year (an artist has none).
type SeedRow = (
    String,
    Option<i64>,
    sqlx::types::Json<Vec<String>>,
    Option<i64>,
);

async fn seeds(state: &AppState, current: &CurrentUser, ids: &[i64]) -> Result<Seeds, ApiError> {
    let mut seeds = Seeds::default();
    for &id in ids {
        let row: Option<SeedRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT i.kind,
                 CASE i.kind WHEN 'artist' THEN i.id WHEN 'album' THEN i.parent_id
                     WHEN 'track' THEN (SELECT a.parent_id FROM items a WHERE a.id = i.parent_id) END,
                 {MUSIC_GENRES},
                 CASE WHEN i.kind != 'artist' THEN coalesce(i.year, (SELECT a.year FROM items a WHERE a.id = i.parent_id)) END
             FROM items i WHERE i.id = ? AND i.kind IN ('artist', 'album', 'track') AND {}",
            item_visible("i", current)
        )))
        .bind(id)
        .fetch_optional(&state.db)
        .await?;
        let Some((_, artist, genres, year)) = row else {
            continue;
        };
        if let Some(artist) = artist {
            seeds.artists.push(artist);
            seeds
                .artists
                .extend(similar_in_library(state, artist).await?);
        }
        if !genres.0.is_empty() {
            seeds.near.push((genres.0, year));
        }
    }
    seeds.artists.sort_unstable();
    seeds.artists.dedup();
    Ok(seeds)
}

/// Artists of the server ListenBrainz finds similar to `artist` (none without its MusicBrainz id,
/// or when ListenBrainz can't be asked).
async fn similar_in_library(state: &AppState, artist: i64) -> Result<Vec<i64>, ApiError> {
    let mbid: Option<String> = sqlx::query_scalar(
        "SELECT json_extract(external_ids, '$.musicbrainz') FROM items WHERE id = ? AND kind = 'artist'",
    )
    .bind(artist)
    .fetch_optional(&state.db)
    .await?
    .flatten();
    let Some(mbid) = mbid else {
        return Ok(Vec::new());
    };
    let similar = similar_mbids(state, &mbid).await?;
    if similar.is_empty() {
        return Ok(Vec::new());
    }
    Ok(sqlx::query_scalar(
        "SELECT id FROM items WHERE kind = 'artist'
         AND json_extract(external_ids, '$.musicbrainz') IN (SELECT value FROM json_each(?))",
    )
    .bind(serde_json::to_string(&similar).expect("ids serialize"))
    .fetch_all(&state.db)
    .await?)
}

/// MusicBrainz ids of the artists similar to `mbid`: kept 30 days; a failed ask (offline) gives
/// none and is tried again an hour later.
pub async fn similar_mbids(state: &AppState, mbid: &str) -> Result<Vec<String>, ApiError> {
    let kept: Option<(Option<String>,)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT similar FROM similar_artists WHERE mbid = ?
         AND ((similar IS NOT NULL AND fetched_at > datetime('now', '-{SIMILAR_DAYS} days'))
           OR (similar IS NULL AND fetched_at > datetime('now', '-1 hour')))"
    )))
    .bind(mbid)
    .fetch_optional(&state.db)
    .await?;
    if let Some((similar,)) = kept {
        return Ok(similar
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default());
    }
    let asked = tokio::time::timeout(
        Duration::from_secs(10),
        crate::metadata::listenbrainz::similar_artists(&state.metadata.http, mbid),
    )
    .await;
    let found = match asked {
        Ok(Ok(found)) => Some(found),
        Ok(Err(e)) => {
            tracing::info!(mbid, error = %e, "similar artists unavailable");
            None
        }
        Err(_) => {
            tracing::info!(mbid, "similar artists: ListenBrainz too slow");
            None
        }
    };
    sqlx::query(
        "INSERT INTO similar_artists (mbid, similar, fetched_at) VALUES (?, ?, datetime('now'))
         ON CONFLICT (mbid) DO UPDATE SET similar = excluded.similar, fetched_at = excluded.fetched_at",
    )
    .bind(mbid)
    .bind(found.as_ref().map(|f| serde_json::to_string(f).expect("ids serialize")))
    .execute(&state.db)
    .await?;
    Ok(found.unwrap_or_default())
}

/// The listener's music tracks the rules allow.
async fn pool(state: &AppState, current: &CurrentUser, rules: &MixRules) -> Result<Pool, ApiError> {
    let mut pool = Pool {
        conditions: vec![
            "i.kind = 'track'".into(),
            "i.library_id IN (SELECT id FROM libraries WHERE kind = 'music')".into(),
            item_visible("i", current),
        ],
        binds: Vec::new(),
        boost: "1".into(),
    };
    if !rules.libraries.is_empty() {
        let list = pool.param(json_list(&rules.libraries));
        pool.conditions.push(format!(
            "i.library_id IN (SELECT value FROM json_each({list}))"
        ));
    }
    if !rules.genres.is_empty() {
        let list = pool.param(json_list(&rules.genres));
        pool.conditions.push(format!(
            "EXISTS (SELECT 1 FROM json_each({GENRES}) g
             WHERE lower(g.value) IN (SELECT lower(value) FROM json_each({list})))"
        ));
    }
    if let Some(year) = rules.year_from {
        let year = pool.param(Bound::Int(year));
        pool.conditions.push(format!("{YEAR} >= {year}"));
    }
    if let Some(year) = rules.year_to {
        let year = pool.param(Bound::Int(year));
        pool.conditions.push(format!("{YEAR} <= {year}"));
    }
    if rules.favorites_only {
        pool.conditions.push(FAVORITE.into());
    }
    if let Some(rating) = rules.min_own_rating {
        let rating = pool.param(Bound::Real(rating));
        pool.conditions
            .push(format!("coalesce({OWN_RATING}, -1) >= {rating}"));
    }
    match rules.played {
        Played::Any => {}
        Played::Never => pool.conditions.push("coalesce(s.play_count, 0) = 0".into()),
        Played::NotLately => pool.conditions.push(format!(
            "coalesce(s.play_count, 0) > 0 AND (s.last_played_at IS NULL
             OR julianday(s.last_played_at) < julianday('now') - {LATELY_DAYS})"
        )),
    }
    if !rules.seeds.is_empty() {
        let seeds = seeds(state, current, &rules.seeds).await?;
        let mut any = Vec::new();
        if !seeds.artists.is_empty() {
            let artists = pool.param(json_list(&seeds.artists));
            any.push(format!("ar.id IN (SELECT value FROM json_each({artists}))"));
            pool.boost = format!(
                "(CASE WHEN ar.id IN (SELECT value FROM json_each({artists})) THEN 2 ELSE 1 END)"
            );
        }
        for (genres, year) in &seeds.near {
            let list = pool.param(json_list(genres));
            let mut near = format!(
                "EXISTS (SELECT 1 FROM json_each({GENRES}) g
                 WHERE lower(g.value) IN (SELECT lower(value) FROM json_each({list})))"
            );
            if let Some(year) = year {
                let year = pool.param(Bound::Int(*year));
                near = format!("({near} AND coalesce(abs({YEAR} - {year}) <= 5, 1))");
            }
            any.push(near);
        }
        // Seeds the listener can't see, or without artist or genres: nothing to play.
        pool.conditions.push(if any.is_empty() {
            "0".into()
        } else {
            format!("({})", any.join(" OR "))
        });
    }
    Ok(pool)
}

/// Takes up to `n` of `candidates` (track, artist) in their order, never an artist of the last
/// `SPACING - 1` tracks (`recent`, newest last, then the picks); when none fits, the next one anyway.
fn spaced(
    candidates: &[(i64, Option<i64>)],
    recent: &[Option<i64>],
    taken: &mut Vec<(i64, Option<i64>)>,
    n: usize,
) {
    let mut history: Vec<Option<i64>> = recent.to_vec();
    history.extend(taken.iter().map(|(_, a)| *a));
    let used = |taken: &Vec<(i64, Option<i64>)>, id: i64| taken.iter().any(|(t, _)| *t == id);
    while taken.len() < n {
        let near: Vec<i64> = history
            .iter()
            .rev()
            .take(SPACING - 1)
            .filter_map(|a| *a)
            .collect();
        let next = candidates
            .iter()
            .find(|(id, artist)| !used(taken, *id) && artist.is_none_or(|a| !near.contains(&a)))
            .or_else(|| candidates.iter().find(|(id, _)| !used(taken, *id)));
        let Some(&next) = next else { break };
        taken.push(next);
        history.push(next.1);
    }
}

/// Up to [`BATCH`] tracks to play next on a radio of `rules` for the listener: drawn at random,
/// weighted by the dial; no artist twice within [`SPACING`] tracks (counting the end of
/// `exclude`, the tracks just played, newest last); `exclude` comes back only when nothing else is left.
pub async fn next_tracks(
    state: &AppState,
    current: &CurrentUser,
    rules: &MixRules,
    exclude: &[i64],
) -> Result<Vec<Playable>, ApiError> {
    if !rules.sound.is_empty() {
        if let Some(picked) = by_sound(state, current, rules, exclude).await? {
            return Ok(picked);
        }
        // No song of theirs analyzed yet: a radio of the same seeds.
        let seeds = MixRules {
            seeds: rules.sound.clone(),
            sound: Vec::new(),
            ..rules.clone()
        };
        return Box::pin(next_tracks(state, current, &seeds, exclude)).await;
    }
    let mut pool = pool(state, current, rules).await?;
    let user = current.user.id;
    // Step 1: candidates in a weighted random order, reading only ids.
    let order = pool.weighted_order(rules.discovery);
    let all = pool.clone();
    let excluded = pool.param(json_list(exclude));
    let fresh = format!("i.id NOT IN (SELECT value FROM json_each({excluded}))");
    let sql = pool.sql("i.id, ar.id", &fresh, &order, POOL);
    let candidates: Vec<(i64, Option<i64>)> = pool.query(&sql, user).fetch_all(&state.db).await?;
    let recent = recent_artists(state, exclude).await?;
    let mut taken = Vec::new();
    spaced(&candidates, &recent, &mut taken, BATCH);
    if taken.len() < BATCH && !exclude.is_empty() {
        // Not enough new: what was just played comes back, the oldest plays first.
        let sql = all.sql("i.id, ar.id", "", &order, POOL);
        let mut again: Vec<(i64, Option<i64>)> = all.query(&sql, user).fetch_all(&state.db).await?;
        let age = |id: i64| exclude.iter().rposition(|e| *e == id).unwrap_or(0);
        again.sort_by_key(|(id, _)| age(*id));
        spaced(&again, &recent, &mut taken, BATCH);
    }
    if taken.is_empty() {
        return Ok(Vec::new());
    }
    // Step 2: the picks, in their order, as the queue shows them.
    let ids: Vec<i64> = taken.iter().map(|(id, _)| *id).collect();
    let rows: Vec<Playable> = sqlx::query_as(sqlx::AssertSqlSafe(item_select_with(
        ", al.title AS album, al.id AS album_id, ar.title AS artist, ar.id AS artist_id",
        "LEFT JOIN items al ON al.id = i.parent_id AND al.kind = 'album'
         LEFT JOIN items ar ON ar.id = al.parent_id AND ar.kind = 'artist'
         WHERE i.id IN (SELECT value FROM json_each(?2))",
    )))
    .bind(user)
    .bind(serde_json::to_string(&ids).expect("ids serialize"))
    .fetch_all(&state.db)
    .await?;
    Ok(ids
        .iter()
        .filter_map(|id| rows.iter().find(|r| r.item.id == *id).cloned())
        .collect())
}

/// Songs a radio by sound looks among (the rules' tracks, in id order).
const SOUND_POOL: i64 = 50_000;
/// The closest songs a batch is drawn from, for variety: a quarter of the candidates, 5 to 30.
const SOUND_CLOSEST: (usize, usize) = (5, 30);

/// A batch of a radio by sound: among the tracks the rules allow, the few ([`SOUND_CLOSEST`]) that sound
/// most like its `sound` items (with a third of the last 3 tracks played, so it drifts), in a random
/// order, artists kept apart. None when none of them is analyzed, or nothing is left.
async fn by_sound(
    state: &AppState,
    current: &CurrentUser,
    rules: &MixRules,
    exclude: &[i64],
) -> Result<Option<Vec<Playable>>, ApiError> {
    use rand::seq::SliceRandom;
    let index = crate::sonic::index(state).await?;
    let mut songs = Vec::new();
    for id in &rules.sound {
        songs.extend(crate::sonic::songs_of(state, *id).await?);
    }
    let Some(seed) = index.centroid(&songs) else {
        return Ok(None);
    };
    let recent = index.centroid(&exclude[exclude.len().saturating_sub(SPACING)..]);
    let target = recent
        .and_then(|r| crate::sonic::Index::blend(&seed, &r, 0.33))
        .unwrap_or(seed);
    let mut pool = pool(state, current, rules).await?;
    let excluded = pool.param(json_list(exclude));
    let fresh = format!("i.id NOT IN (SELECT value FROM json_each({excluded}))");
    let sql = pool.sql("i.id, ar.id", &fresh, "ORDER BY i.id", SOUND_POOL);
    let candidates: Vec<(i64, Option<i64>)> = pool
        .query(&sql, current.user.id)
        .fetch_all(&state.db)
        .await?;
    let artist: std::collections::HashMap<i64, Option<i64>> = candidates.iter().copied().collect();
    let ids: Vec<i64> = candidates.iter().map(|(id, _)| *id).collect();
    let mut closest: Vec<(i64, Option<i64>)> = index
        .rank(&target, &ids)
        .into_iter()
        .take((ids.len() / 4).clamp(SOUND_CLOSEST.0, SOUND_CLOSEST.1))
        .map(|(id, _)| (id, artist[&id]))
        .collect();
    if closest.is_empty() {
        return Ok(None);
    }
    closest.shuffle(&mut rand::rng());
    let mut taken = Vec::new();
    spaced(
        &closest,
        &recent_artists(state, exclude).await?,
        &mut taken,
        BATCH,
    );
    let ids: Vec<i64> = taken.iter().map(|(id, _)| *id).collect();
    Ok(Some(
        crate::api::items::playable_ids(state, current, &ids).await?,
    ))
}

/// The artists of the last tracks of `played` (oldest first), for the spacing.
async fn recent_artists(state: &AppState, played: &[i64]) -> Result<Vec<Option<i64>>, ApiError> {
    let mut artists = Vec::new();
    for id in &played[played.len().saturating_sub(SPACING - 1)..] {
        let artist: Option<i64> = sqlx::query_scalar(
            "SELECT al.parent_id FROM items i JOIN items al ON al.id = i.parent_id WHERE i.id = ?",
        )
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .flatten();
        artists.push(artist);
    }
    Ok(artists)
}

/// Up to `n` albums a radio of `rules` plays, at random; `covered`: only those with a cover.
async fn albums(
    state: &AppState,
    current: &CurrentUser,
    rules: &MixRules,
    n: i64,
    covered: bool,
) -> Result<Vec<i64>, ApiError> {
    let pool = pool(state, current, rules).await?;
    let cover = "coalesce(al.local_poster, al.poster, al.poster_remote) IS NOT NULL";
    let sql = pool.sql(
        "al.id",
        if covered { cover } else { "al.id IS NOT NULL" },
        &format!("GROUP BY al.id ORDER BY {cover} DESC, random()"),
        n,
    );
    let rows: Vec<(i64,)> = pool
        .query(&sql, current.user.id)
        .fetch_all(&state.db)
        .await?;
    Ok(rows.into_iter().map(|(id,)| id).collect())
}

/// A ready-made radio: computed for the listener, never stored (Save makes it a radio).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct SuggestedRadio {
    /// What `{ suggested: key }` plays: `genre:<name>`, `decade:<year>`, `rediscover`, `new` or `favorites`.
    pub key: String,
    pub title: String,
    pub rules: MixRules,
    /// Up to 4 albums it plays, for its cover.
    pub cover_ids: Vec<i64>,
    /// The colours of its first album that has some: its tile tints the page like a title's.
    #[schema(value_type = Option<crate::metadata::palette::Palette>)]
    pub colors: Option<sqlx::types::Json<crate::metadata::palette::Palette>>,
}

/// The title and rules of the ready-made radio `key`; `None` for a key that isn't one.
pub fn suggested_rules(key: &str) -> Option<(String, MixRules)> {
    let rules = MixRules::default();
    Some(match key {
        "rediscover" => (
            "Rediscover".into(),
            MixRules {
                played: Played::NotLately,
                discovery: 0,
                ..rules
            },
        ),
        "new" => (
            "New to you".into(),
            MixRules {
                discovery: 100,
                ..rules
            },
        ),
        "favorites" => (
            "Your favorites".into(),
            MixRules {
                favorites_only: true,
                discovery: 0,
                ..rules
            },
        ),
        _ => {
            if let Some(genre) = key.strip_prefix("genre:") {
                let genre = genre.trim();
                if genre.is_empty() || genre.chars().count() > 100 {
                    return None;
                }
                (
                    genre.to_owned(),
                    MixRules {
                        genres: vec![genre.to_owned()],
                        ..rules
                    },
                )
            } else {
                let decade: i64 = key.strip_prefix("decade:")?.parse().ok()?;
                if !(0..=2990).contains(&decade) || decade % 10 != 0 {
                    return None;
                }
                (
                    format!("{decade}s"),
                    MixRules {
                        year_from: Some(decade),
                        year_to: Some(decade + 9),
                        ..rules
                    },
                )
            }
        }
    })
}

/// SQL over the listener's visible music tracks (`i`, their state `s`, album `al`, artist `ar`).
fn visible_music(current: &CurrentUser) -> String {
    format!(
        "FROM items i
        LEFT JOIN user_item_state s ON s.item_id = i.id AND s.user_id = ?1
        LEFT JOIN items al ON al.id = i.parent_id AND al.kind = 'album'
        LEFT JOIN items ar ON ar.id = al.parent_id AND ar.kind = 'artist'
        WHERE i.kind = 'track' AND i.library_id IN (SELECT id FROM libraries WHERE kind = 'music') AND {}",
        item_visible("i", current)
    )
}

/// The genres of the listener's music (a track's, else its album's or artist's), commonest first;
/// `played`: only what they played, most played first.
pub async fn music_genres(
    state: &AppState,
    current: &CurrentUser,
    played: bool,
    limit: i64,
) -> Result<Vec<String>, ApiError> {
    let (filter, order) = if played {
        ("AND s.play_count > 0", "sum(t.plays)")
    } else {
        ("", "count(*)")
    };
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT g.value FROM (SELECT {GENRES} AS genres, coalesce(s.play_count, 0) AS plays {} {filter}) t,
             json_each(t.genres) g
         GROUP BY lower(g.value) ORDER BY {order} DESC, g.value LIMIT {limit}",
        visible_music(current),
    )))
    .bind(current.user.id)
    .fetch_all(&state.db)
    .await?)
}

/// The listener's ready-made radios: their most played genres (up to 6; the library's commonest
/// before they played anything), Rediscover, New to you, Your favorites and their two most played
/// decades; each only when it has music.
pub async fn suggested(
    state: &AppState,
    current: &CurrentUser,
) -> Result<Vec<SuggestedRadio>, ApiError> {
    let mut top = music_genres(state, current, true, 6).await?;
    if top.is_empty() {
        top = music_genres(state, current, false, 6).await?;
    }
    let decades: Vec<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT ({YEAR} / 10) * 10 AS decade {} AND s.play_count > 0 AND {YEAR} IS NOT NULL
         GROUP BY decade ORDER BY sum(s.play_count) DESC, decade LIMIT 2",
        visible_music(current)
    )))
    .bind(current.user.id)
    .fetch_all(&state.db)
    .await?;
    let mut keys: Vec<String> = top.iter().map(|g| format!("genre:{g}")).collect();
    keys.extend(["rediscover", "new", "favorites"].map(String::from));
    keys.extend(decades.iter().map(|d| format!("decade:{d}")));
    let mut radios = Vec::new();
    for key in keys {
        let Some((title, rules)) = suggested_rules(&key) else {
            continue;
        };
        let cover_ids = albums(state, current, &rules, 4, false).await?;
        if !cover_ids.is_empty() {
            let mut colors = None;
            for album in &cover_ids {
                colors = sqlx::query_scalar(
                    "SELECT colors FROM items WHERE id = ? AND colors IS NOT NULL",
                )
                .bind(album)
                .fetch_optional(&state.db)
                .await?;
                if colors.is_some() {
                    break;
                }
            }
            radios.push(SuggestedRadio {
                key,
                title,
                rules,
                cover_ids,
                colors,
            });
        }
    }
    Ok(radios)
}

/// Side of the mosaic poster, in pixels (2×2 covers).
const MOSAIC: u32 = 512;

/// A radio's poster: a 2×2 mosaic (JPEG) of covers of the albums it plays (fewer than 4 repeat);
/// `None` when none has a cover.
pub async fn mosaic(
    state: &AppState,
    current: &CurrentUser,
    rules: &MixRules,
) -> Result<Option<Vec<u8>>, ApiError> {
    let mut covers = Vec::new();
    for album in albums(state, current, rules, 4, true).await? {
        if let Some((bytes, _)) = image_file(state, album, "poster", None, false).await? {
            covers.push(bytes);
        }
    }
    let jpeg = tokio::task::spawn_blocking(move || -> anyhow::Result<Option<Vec<u8>>> {
        let images: Vec<image::DynamicImage> = covers
            .iter()
            .filter_map(|bytes| image::load_from_memory(bytes).ok())
            .collect();
        if images.is_empty() {
            return Ok(None);
        }
        let half = MOSAIC / 2;
        let mut canvas = image::RgbImage::new(MOSAIC, MOSAIC);
        for k in 0..4u32 {
            let tile = images[k as usize % images.len()]
                .resize_to_fill(half, half, image::imageops::FilterType::CatmullRom)
                .to_rgb8();
            image::imageops::replace(
                &mut canvas,
                &tile,
                i64::from(k % 2 * half),
                i64::from(k / 2 * half),
            );
        }
        let mut jpeg = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 85).encode_image(&canvas)?;
        Ok(Some(jpeg))
    })
    .await
    .map_err(anyhow::Error::from)??;
    Ok(jpeg)
}

/// Ids of tracks, distinct, for `exclude`; at most [`MAX_EXCLUDE`] (the newest).
pub fn trim_exclude(exclude: &[i64]) -> Vec<i64> {
    let mut seen = HashSet::new();
    let newest = &exclude[exclude.len().saturating_sub(MAX_EXCLUDE)..];
    // Keep each id at its newest place.
    let mut kept: Vec<i64> = newest
        .iter()
        .rev()
        .filter(|id| seen.insert(**id))
        .copied()
        .collect();
    kept.reverse();
    kept
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rules_are_checked() {
        assert!(MixRules::default().check().is_ok());
        let bad = [
            MixRules {
                discovery: 101,
                ..MixRules::default()
            },
            MixRules {
                year_from: Some(2000),
                year_to: Some(1990),
                ..MixRules::default()
            },
            MixRules {
                min_own_rating: Some(11.0),
                ..MixRules::default()
            },
            MixRules {
                genres: vec![" ".into()],
                ..MixRules::default()
            },
            MixRules {
                seeds: (0..21).collect(),
                ..MixRules::default()
            },
        ];
        for rules in bad {
            assert!(rules.check().is_err(), "{rules:?}");
        }
        let parsed: MixRules = serde_json::from_str(r#"{"played":"not_lately"}"#).unwrap();
        assert_eq!((parsed.played, parsed.discovery), (Played::NotLately, 30));
    }

    #[test]
    fn suggested_keys_give_rules() {
        assert_eq!(suggested_rules("genre:House").unwrap().1.genres, ["House"]);
        let (title, decade) = suggested_rules("decade:1990").unwrap();
        assert_eq!(
            (title.as_str(), decade.year_from, decade.year_to),
            ("1990s", Some(1990), Some(1999))
        );
        assert_eq!(suggested_rules("new").unwrap().1.discovery, 100);
        for bad in ["decade:1995", "decade:x", "genre:", "other"] {
            assert!(suggested_rules(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn artists_are_spaced_then_relaxed() {
        // Artists 10, 10, 20, 30 after 20: 10, 30, 20 (two tracks after the last 20), then 10.
        let candidates = [(1, Some(10)), (2, Some(10)), (3, Some(20)), (4, Some(30))];
        let mut taken = Vec::new();
        spaced(&candidates, &[Some(20)], &mut taken, 4);
        let ids: Vec<i64> = taken.iter().map(|(id, _)| *id).collect();
        assert_eq!(ids, [1, 4, 3, 2]);
        // One artist only: the spacing gives way.
        let mut taken = Vec::new();
        spaced(&[(1, Some(1)), (2, Some(1))], &[], &mut taken, 3);
        assert_eq!(taken.len(), 2);
    }

    #[test]
    fn exclude_keeps_the_newest_once() {
        assert_eq!(trim_exclude(&[1, 2, 1, 3]), [2, 1, 3]);
        assert_eq!(
            trim_exclude(&(0..600).collect::<Vec<_>>()).len(),
            MAX_EXCLUDE
        );
    }
}
