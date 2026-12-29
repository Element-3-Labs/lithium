//! Browsing library contents.

use std::collections::BTreeMap;

use axum::Json;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};
use sqlx::types::Json as DbJson;
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::auth::Admin;
use crate::auth::CurrentUser;
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};
use crate::library::{self, ItemKind};
use crate::metadata::{self, images};

const DEFAULT_LIMIT: i64 = 100;
const MAX_LIMIT: i64 = 500;

#[derive(Debug, Clone, Serialize, ToSchema, sqlx::FromRow)]
pub struct Item {
    pub id: i64,
    pub library_id: i64,
    pub parent_id: Option<i64>,
    pub kind: ItemKind,
    pub title: String,
    pub year: Option<i64>,
    /// Season, episode or track number.
    pub index_number: Option<i64>,
    pub added_at: String,
    /// Number of direct children (seasons, episodes, albums, tracks).
    pub child_count: i64,
    pub overview: Option<String>,
    #[schema(value_type = Vec<String>)]
    pub genres: DbJson<Vec<String>>,
    /// Release or air date (YYYY-MM-DD).
    pub air_date: Option<String>,
    /// Ids at providers: tmdb, imdb, tvmaze, thetvdb, musicbrainz.
    #[schema(value_type = BTreeMap<String, String>)]
    pub external_ids: DbJson<BTreeMap<String, String>>,
    /// `pending`, `matched`, `local` (info from an NFO only), `unmatched`, `failed` or `none`.
    pub metadata_status: String,
    /// Image URL; add `width=` for a resized JPEG. A season or a song without its own has its
    /// show's or album's; music with no picture at all, a drawn cover.
    pub poster_url: Option<String>,
    pub backdrop_url: Option<String>,
    /// Palette derived from the poster, for artwork-adaptive UIs. A song has its album's.
    #[schema(value_type = Option<crate::metadata::palette::Palette>)]
    pub colors: Option<DbJson<crate::metadata::palette::Palette>>,
    /// Signed-in user's resume position in seconds (0 when not started or finished).
    pub position: f64,
    /// Duration in seconds last reported by a player, if any (for drawing resume progress).
    pub duration: Option<f64>,
    /// Length in seconds of the item's newest file, as probed (a track's length); null when
    /// unknown: no file, or not probed yet.
    pub length: Option<f64>,
    /// Codec of the newest file's first audio stream, as probed (`mp3`, `flac`, `aac`, `alac`,
    /// `opus`, `vorbis`, `pcm_s16le`…); null when unknown.
    pub audio_codec: Option<String>,
    /// The newest file's overall bitrate in bits per second, as probed; null when unknown.
    pub bitrate: Option<i64>,
    /// Sample rate in Hz of the newest file's first audio stream, as probed; null when unknown.
    pub sample_rate: Option<i64>,
    /// Channels of the newest file's first audio stream (2 for stereo), as probed; null when unknown.
    pub audio_channels: Option<i64>,
    /// A song's volume leveling (ReplayGain) in dB: what brings its newest file, as measured, to
    /// −18 LUFS, kept so its peak stays under −1 dBTP. Null until measured, and for everything else.
    #[sqlx(default)]
    pub track_gain: Option<f64>,
    /// The same for the song's album, measured over all its songs (their differences kept).
    #[sqlx(default)]
    pub album_gain: Option<f64>,
    /// Whether the signed-in user may download this item: the server, their own permission and
    /// the item's library all allow it.
    pub can_download: bool,
    /// Whether it, or something in it, can be downloaded to this server from a linked one (admins:
    /// `GET /items/{id}/copy` says what).
    pub can_copy: bool,
    /// Movies, shows, albums and artists, for owners and admins: whether it is monitored (a
    /// title's wanted entry searched, an artist followed for new albums). Null otherwise.
    #[sqlx(default)]
    pub monitored: Option<bool>,
    /// Whether the signed-in user watched (or listened to) this item.
    pub watched: bool,
    pub play_count: i64,
    pub last_played_at: Option<String>,
    /// For shows, seasons, artists and albums: playable items below not yet watched.
    pub unwatched_count: Option<i64>,
    /// Movies and shows: certification as shown, e.g. `PG-13` or `12`.
    pub content_rating: Option<String>,
    /// Minimum age derived from the rating; null when unrated.
    pub min_age: Option<i64>,
    /// `provider` or `manual` (set by an admin; providers never replace it).
    pub rating_source: Option<String>,
    /// Minutes (an episode's typical length for shows).
    pub runtime: Option<i64>,
    pub tagline: Option<String>,
    /// Studios (movies) or networks (shows).
    #[schema(value_type = Vec<String>)]
    pub studios: DbJson<Vec<String>>,
    /// Scores by source (TMDB, TVmaze, IMDb, Rotten Tomatoes, Metacritic).
    #[schema(value_type = Vec<crate::metadata::details::Score>)]
    pub scores: DbJson<Vec<crate::metadata::details::Score>>,
    /// A streaming library's movie or show: `pending` while its first check runs, then
    /// `available` or `unavailable`. Null for everything else, and when the person has their own
    /// copy of the title in a library they can see (the stream isn't the only way to play it).
    #[sqlx(default)]
    pub stream_state: Option<String>,
    /// An episode's show, as rows show it: the show's title, the season's number, and the
    /// season's poster (else the show's). Null for everything else.
    #[sqlx(default)]
    pub show_title: Option<String>,
    #[sqlx(default)]
    pub season_number: Option<i64>,
    #[sqlx(default)]
    pub show_poster_url: Option<String>,
    /// A song or album found by `GET /search` with a kind: its album's title (a song), and its
    /// artist's id. Null everywhere else.
    #[sqlx(default)]
    pub album_title: Option<String>,
    #[sqlx(default)]
    pub artist_id: Option<i64>,
    /// An album's or a song's artist, wherever it's listed (a tile names them).
    #[sqlx(default)]
    pub artist_name: Option<String>,
    /// A radio station: the stream it plays (straight from the station), its homepage, its
    /// country and its id in the station directory. Null for everything else.
    #[sqlx(default)]
    pub stream_url: Option<String>,
    #[sqlx(default)]
    pub homepage: Option<String>,
    #[sqlx(default)]
    pub country: Option<String>,
    #[sqlx(default)]
    pub directory_id: Option<String>,
    /// How it sorts: the title without a leading "The", "A" or "An", unless an admin set it.
    #[sqlx(default)]
    pub sort_title: String,
    /// Fields an admin edited by hand; refreshes leave them alone.
    #[sqlx(default)]
    #[schema(value_type = Vec<String>)]
    pub locked: DbJson<Vec<String>>,
    /// Labels admins gave it.
    #[sqlx(default)]
    #[schema(value_type = Vec<String>)]
    pub tags: DbJson<Vec<String>>,
    /// A radio (kind `mix`): what it plays. Null for everything else.
    #[sqlx(default)]
    #[schema(value_type = Option<crate::radio::mix::MixRules>)]
    pub mix_rules: Option<DbJson<crate::radio::mix::MixRules>>,
    /// A show in Continue watching (`GET /me/continue`): the episode after the furthest one
    /// watched. Absent everywhere else.
    #[sqlx(skip)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub up_next: Option<UpNext>,
}

/// A show's next episode to watch: its season and episode numbers, and its title.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct UpNext {
    pub season: i64,
    pub episode: Option<i64>,
    pub title: String,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct MediaFile {
    /// Negative for a linked server's file (it plays from that server).
    pub id: i64,
    pub file_name: String,
    pub size: i64,
    /// The linked server it's on; null for this server's own.
    pub server: Option<String>,
    /// False while its linked server can't be reached.
    pub reachable: bool,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub hdr: bool,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ItemDetail {
    #[serde(flatten)]
    pub item: Item,
    pub files: Vec<MediaFile>,
    /// Actors in billing order, then creators, directors and writers.
    pub credits: Vec<CreditEntry>,
    /// Files next to the media this item uses (names only); null when none.
    pub local_files: LocalFileNames,
    /// How sure the automatic match is (0–100); null when never judged.
    pub match_confidence: Option<i64>,
    /// Plain-language reasons the match may be wrong; empty when it's clear.
    pub match_notes: Vec<String>,
    /// An admin confirmed the match or chose it by hand.
    pub match_checked: bool,
    /// The best other candidate, when the match is doubtful.
    pub match_alternative: Option<MatchCandidate>,
    /// File name of the NFO next to the media holding a fixed or confirmed match; null when
    /// only this server keeps it.
    pub match_saved_to: Option<String>,
    /// A streaming library's title (seasons and episodes: their show's): whether a release was
    /// found to stream it. Null outside streaming libraries.
    pub stream: Option<StreamInfo>,
    /// Music: the genres around this one's own, for an equalizer to fall back on when its own
    /// name no style: a track's album's then its artist's, an album's artist's. Empty otherwise.
    pub family_genres: Vec<String>,
    /// A movie's or show's trailer; null when it has none (and for other kinds).
    pub trailer: Option<super::trailers::Trailer>,
}

/// What a streaming library's title streams from.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct StreamInfo {
    /// `pending` (first check running), `available` or `unavailable`.
    pub state: String,
    /// Quality of the kept release, e.g. `webdl-1080p`.
    pub quality: Option<String>,
    pub seeders: Option<i64>,
    /// When it was last checked (ISO 8601, UTC); null before the first check.
    pub checked_at: Option<String>,
}

/// A provider entry an item could be matched to.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct MatchCandidate {
    /// TMDB, TVmaze or MusicBrainz id, as `PUT /items/{id}/metadata/match` takes it.
    pub provider_id: String,
    pub title: String,
    pub year: Option<i64>,
    pub poster_url: Option<String>,
    #[serde(default)]
    pub overview: Option<String>,
    /// It is the item's current match.
    #[serde(default)]
    pub current: bool,
}

/// An item's match verdict: confidence, reasons, checked, and the alternative.
pub(crate) fn match_verdict(
    notes: Option<String>,
    alternative: Option<String>,
) -> (Vec<String>, Option<MatchCandidate>) {
    (
        notes
            .and_then(|n| serde_json::from_str(&n).ok())
            .unwrap_or_default(),
        alternative.and_then(|a| serde_json::from_str(&a).ok()),
    )
}

/// Artwork and info found next to the media, by file name.
#[derive(Debug, Default, Serialize, ToSchema)]
pub struct LocalFileNames {
    pub poster: Option<String>,
    pub backdrop: Option<String>,
    pub nfo: Option<String>,
}

/// A person credited on an item.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct CreditEntry {
    pub person_id: i64,
    pub name: String,
    pub role: crate::metadata::details::CreditRole,
    /// Character played (actors); empty otherwise.
    pub character: String,
    pub photo_url: Option<String>,
}

/// URL of a person's photo, or null (`p` is the people row).
pub(crate) const PERSON_PHOTO_URL: &str =
    "CASE WHEN p.photo_source IS NOT NULL THEN '/api/v1/people/' || p.id || '/photo' END";

#[derive(Debug, Serialize, ToSchema)]
pub struct ItemPage {
    pub items: Vec<Item>,
    /// Number of matching items across all pages.
    pub total: i64,
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ItemQuery {
    /// Case-insensitive title search.
    pub q: Option<String>,
    /// Page size (default 100, at most 500).
    pub limit: Option<i64>,
    pub offset: Option<i64>,
    /// `title` (default), `added` (a show by its newest episode), `year`, `rating` (best score
    /// as a share of its scale), `rotten_tomatoes` (the Tomatometer) or `played` (the caller's
    /// latest play in it).
    #[param(inline)]
    pub sort: Option<ItemSort>,
    /// `asc` or `desc`; `title` defaults to ascending, the others to descending. Titles
    /// without the value (no year, rating or play) come last either way.
    #[param(inline)]
    pub order: Option<SortOrder>,
    /// Only titles the caller hasn't finished (a show: at least one unwatched episode).
    pub unwatched: Option<bool>,
    /// Only titles with this genre.
    pub genre: Option<String>,
    /// Only titles with a Rotten Tomatoes score of 60% or more ("fresh").
    pub fresh: Option<bool>,
    /// With `sort=rating`: rate by this source only, instead of each title's best score.
    #[param(inline)]
    pub rating_source: Option<RatingSource>,
    /// Admins: only a streaming library's titles with no playable release, hidden otherwise.
    pub unavailable: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum ItemSort {
    Title,
    Added,
    Year,
    Rating,
    #[serde(rename = "rotten_tomatoes")]
    RottenTomatoes,
    Played,
}

/// A score source to sort by rating with.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum RatingSource {
    Tmdb,
    Tvmaze,
    Imdb,
    RottenTomatoes,
    Metacritic,
}

impl RatingSource {
    fn key(self) -> &'static str {
        match self {
            Self::Tmdb => "tmdb",
            Self::Tvmaze => "tvmaze",
            Self::Imdb => "imdb",
            Self::RottenTomatoes => "rotten_tomatoes",
            Self::Metacritic => "metacritic",
        }
    }
}

/// Item `i`'s score as a share of its scale (0–1): from `source`, else its best; null without.
fn rating(source: Option<RatingSource>) -> String {
    match source {
        None => RATING.to_owned(),
        Some(source) => format!(
            "(SELECT max(json_extract(sc.value, '$.value') * 1.0 / json_extract(sc.value, '$.max'))
             FROM json_each(i.scores) sc WHERE json_extract(sc.value, '$.max') > 0
             AND json_extract(sc.value, '$.source') = '{}')",
            source.key()
        ),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum SortOrder {
    Asc,
    Desc,
}

/// Best score of item `i` as a share of its scale (0–1); null without scores.
pub(crate) const RATING: &str =
    "(SELECT max(json_extract(sc.value, '$.value') * 1.0 / json_extract(sc.value, '$.max'))
     FROM json_each(i.scores) sc WHERE json_extract(sc.value, '$.max') > 0)";

/// Rotten Tomatoes score of item `i` (0–100); null without one.
const ROTTEN_TOMATOES: &str =
    "(SELECT max(json_extract(sc.value, '$.value')) FROM json_each(i.scores) sc
     WHERE json_extract(sc.value, '$.source') = 'rotten_tomatoes')";

/// The latest play by the user bound as `?1` of item `i` or of anything in it; null if never.
/// From the items to their states, not over the person's whole history for each one.
const PLAYED: &str = "(SELECT max(u.last_played_at) FROM (SELECT i.id AS id
       UNION ALL SELECT c.id FROM items c WHERE c.parent_id = i.id
       UNION ALL SELECT e.id FROM items c JOIN items e ON e.parent_id = c.id WHERE c.parent_id = i.id) d
     CROSS JOIN user_item_state u WHERE u.item_id = d.id AND u.user_id = ?1)";

/// `ORDER BY` for a library listing: missing values last in either direction, then by title so
/// pages never overlap.
pub fn order_by(sort: ItemSort, order: Option<SortOrder>, source: Option<RatingSource>) -> String {
    let natural = if sort == ItemSort::Title {
        SortOrder::Asc
    } else {
        SortOrder::Desc
    };
    let dir = match order.unwrap_or(natural) {
        SortOrder::Asc => "ASC",
        SortOrder::Desc => "DESC",
    };
    let key = match sort {
        ItemSort::Title => return format!("i.sort_title {dir}, i.year {dir}, i.id {dir}"),
        ItemSort::Added => NEWEST.to_owned(),
        ItemSort::Year => "i.year".to_owned(),
        ItemSort::Rating => rating(source),
        ItemSort::RottenTomatoes => ROTTEN_TOMATOES.to_owned(),
        ItemSort::Played => PLAYED.to_owned(),
    };
    format!("{key} {dir} NULLS LAST, i.sort_title, i.id")
}

/// SQL for the group a title falls in under `sort` (the library jump bar): `#`/`A`–`Z`, a
/// decade, a score out of 10, or a year.
pub fn group_label(sort: ItemSort, source: Option<RatingSource>) -> String {
    match sort {
        ItemSort::Title => "CASE WHEN substr(i.sort_title, 1, 1) BETWEEN 'a' AND 'z'
             THEN upper(substr(i.sort_title, 1, 1)) ELSE '#' END"
            .to_owned(),
        ItemSort::Year => {
            "CASE WHEN i.year IS NULL THEN 'Unknown' ELSE (i.year / 10 * 10) || 's' END".to_owned()
        }
        ItemSort::Rating => {
            let rating = rating(source);
            format!("coalesce(CAST(CAST({rating} * 10 AS INTEGER) AS TEXT), 'Unrated')")
        }
        ItemSort::RottenTomatoes => format!(
            "coalesce(CAST(min(CAST({ROTTEN_TOMATOES} AS INTEGER) / 10 * 10, 90) AS TEXT) || '%', 'Unrated')"
        ),
        ItemSort::Added => format!("substr({NEWEST}, 1, 4)"),
        ItemSort::Played => format!("coalesce(substr({PLAYED}, 1, 4), 'Never')"),
    }
}

/// `WHERE` of a library listing, for both the page and its index. Binds: `?1` user, `?2`
/// library, `?3` lower-case search, `?4` genre, `?5` unwatched only, `?6` fresh only.
fn listing_filter(current: &CurrentUser, query: &ItemQuery) -> String {
    // Hidden titles (no playable release) are listed only for admins asking for them.
    let shown = if query.unavailable == Some(true) && library::is_admin(current) {
        format!("NOT {}", library::shown("i"))
    } else {
        library::shown("i")
    };
    format!(
        "i.library_id = ?2 AND i.parent_id IS NULL AND (?3 IS NULL OR instr(lower(i.title), ?3) > 0)
         AND (?4 IS NULL OR EXISTS (SELECT 1 FROM json_each(i.genres) g WHERE g.value = ?4))
         AND (NOT ?5 OR {UNWATCHED}) AND (NOT ?6 OR {ROTTEN_TOMATOES} >= 60) AND {shown} AND {} AND {}",
        crate::parental::limits_filter("i", &current.user),
        library::in_chosen_language("i", current)
    )
}

/// The search, genre, unwatched and fresh values of a listing query, as bound by
/// [`listing_filter`].
fn listing_values(query: &ItemQuery) -> (Option<String>, Option<String>, bool, bool) {
    let q = query
        .q
        .as_deref()
        .map(|q| q.trim().to_lowercase())
        .filter(|q| !q.is_empty());
    let genre = query.genre.clone().filter(|g| !g.is_empty());
    (
        q,
        genre,
        query.unwatched.unwrap_or(false),
        query.fresh.unwrap_or(false),
    )
}

/// `FROM … WHERE` of the playable items under item `i` (episodes of a show, tracks of an
/// artist) that the user bound as `?1` hasn't finished.
macro_rules! unwatched_under {
    () => {
        "FROM items d
        WHERE d.kind IN ('movie', 'episode', 'track', 'video')
          AND (d.parent_id = i.id OR d.parent_id IN (SELECT id FROM items WHERE parent_id = i.id))
          AND NOT EXISTS (SELECT 1 FROM user_item_state u WHERE u.item_id = d.id AND u.user_id = ?1 AND u.watched = 1)"
    };
}

/// Item `i` isn't finished by the user bound as `?1`: for a show or artist, something in it.
const UNWATCHED: &str = concat!(
    "(CASE WHEN i.kind IN ('show', 'season', 'artist', 'album') THEN EXISTS (SELECT 1 ",
    unwatched_under!(),
    ") ELSE NOT EXISTS (SELECT 1 FROM user_item_state u WHERE u.item_id = i.id AND u.user_id = ?1 AND u.watched = 1) END)"
);

/// When item `i` last got something new: its own addition, or its newest grandchild's (a
/// show's episodes, an artist's tracks).
pub(crate) const NEWEST: &str =
    "coalesce((SELECT max(e.added_at) FROM items c JOIN items e ON e.parent_id = c.id
     WHERE c.parent_id = i.id), i.added_at)";

/// The poster URL of item alias `i`. An artist without a picture of its own shows the cover of
/// its newest album (MusicBrainz has no artist images); a season, its show's poster; a track, its
/// album's cover; an episode or a clip, a frame of its newest file; music with no picture at all, a drawn
/// cover ([`drawn_cover`]) (made on request, see [`image_file`]). `h` is the picture's ThumbHash, once
/// made (`library::pictures`): what the apps draw until it has loaded.
pub(crate) fn poster_url(i: &str) -> String {
    let own = format!("coalesce('&h=' || {i}.poster_hash, '')");
    format!(
        "coalesce(
            CASE WHEN coalesce({i}.local_poster, {i}.poster, {i}.poster_remote) IS NOT NULL OR {i}.link_poster = 1
                 THEN '/api/v1/items/' || {i}.id || '/images/poster?v=' || {i}.local_mtime || '-' || coalesce({i}.metadata_updated_at, '') || {own} END,
            CASE WHEN {i}.kind = 'artist' THEN (
                SELECT '/api/v1/items/' || a.id || '/images/poster?v=' || a.local_mtime || '-' || coalesce(a.metadata_updated_at, '') || coalesce('&h=' || a.poster_hash, '')
                FROM items a
                WHERE a.parent_id = {i}.id AND (coalesce(a.local_poster, a.poster, a.poster_remote) IS NOT NULL OR a.link_poster = 1)
                ORDER BY coalesce(a.air_date, a.year || '') DESC, a.id DESC LIMIT 1) END,
            CASE WHEN {i}.kind IN ('season', 'track') THEN (
                SELECT '/api/v1/items/' || g.id || '/images/poster?v=' || g.local_mtime || '-' || coalesce(g.metadata_updated_at, '') || coalesce('&h=' || g.poster_hash, '')
                FROM items g WHERE g.id = {i}.parent_id AND (coalesce(g.local_poster, g.poster, g.poster_remote) IS NOT NULL OR g.link_poster = 1)) END,
            CASE WHEN {i}.kind IN ('episode', 'video') THEN (
                SELECT '/api/v1/items/' || {i}.id || '/images/poster?v=f' || f.id || {own}
                FROM media_files f WHERE f.item_id = {i}.id ORDER BY f.id DESC LIMIT 1) END,
            -- Music without any picture: a drawn cover (a song, its album's).
            CASE WHEN {i}.kind IN ('artist', 'album')
                 THEN '/api/v1/items/' || {i}.id || '/images/poster?v=d-' || coalesce({i}.metadata_updated_at, '')
                 WHEN {i}.kind = 'track' THEN (
                SELECT '/api/v1/items/' || a.id || '/images/poster?v=d-' || coalesce(a.metadata_updated_at, '')
                FROM items a WHERE a.id = {i}.parent_id) END)"
    )
}

/// `value` (an expression over `f.probe`) read from the file the row `i` plays, its newest.
macro_rules! newest_probe {
    ($value:literal) => {
        concat!(
            "(SELECT ",
            $value,
            " FROM played_files f WHERE f.item_id = i.id)"
        )
    };
}

/// [`Item::length`] of the row `i`: its newest file's probed duration.
pub(crate) const FILE_LENGTH: &str =
    newest_probe!("CAST(json_extract(f.probe, '$.duration') AS REAL)");
/// [`Item::audio_codec`] and [`Item::bitrate`] of the row `i`, from the same file.
const FILE_AUDIO_CODEC: &str = newest_probe!("json_extract(f.probe, '$.audio[0].codec')");
const FILE_BITRATE: &str = newest_probe!("CAST(json_extract(f.probe, '$.bitrate') AS INTEGER)");
/// [`Item::sample_rate`] and [`Item::audio_channels`] of the row `i`, from that file's first audio stream.
const FILE_SAMPLE_RATE: &str =
    newest_probe!("CAST(json_extract(f.probe, '$.audio[0].sample_rate') AS INTEGER)");
const FILE_AUDIO_CHANNELS: &str =
    newest_probe!("CAST(json_extract(f.probe, '$.audio[0].channels') AS INTEGER)");

/// [`Item::can_download`] of the row `i` for the user bound as `?1`: the rule of `CurrentUser`'s
/// `can_download`, plus the item's library switch, and a file stored on disk: the item's own, or
/// one of its children's or grandchildren's (a show's or an artist's). Titles a streaming library
/// plays from torrents have none.
const CAN_DOWNLOAD: &str =
    "(coalesce((SELECT l.allow_downloads FROM libraries l WHERE l.id = i.library_id), 0)
     AND coalesce((SELECT coalesce(u.downloads, u.kind = 'local') FROM users u WHERE u.id = ?1), 0)
     AND EXISTS (SELECT 1 FROM settings WHERE key = 'media_downloads' AND value = 'true')
     AND (EXISTS (SELECT 1 FROM media_files f WHERE f.item_id = i.id)
          OR EXISTS (SELECT 1 FROM items c JOIN media_files f ON f.item_id = c.id WHERE c.parent_id = i.id)
          OR EXISTS (SELECT 1 FROM items c JOIN items g ON g.parent_id = c.id JOIN media_files f ON f.item_id = g.id
                     WHERE c.parent_id = i.id)))";

/// Whether the user bound as `?1` has their own copy of top-level item `i` (a stream's title): the
/// same kind with a shared provider id, in a folder library they can see. A stream is then not the
/// only way to play it.
const OWN_COPY: &str = "EXISTS (SELECT 1 FROM items o JOIN libraries ol ON ol.id = o.library_id
     WHERE ol.source = 'folders' AND o.parent_id IS NULL AND o.kind = i.kind
       AND (json_extract(o.external_ids, '$.tmdb') = json_extract(i.external_ids, '$.tmdb')
         OR json_extract(o.external_ids, '$.imdb') = json_extract(i.external_ids, '$.imdb')
         OR json_extract(o.external_ids, '$.thetvdb') = json_extract(i.external_ids, '$.thetvdb')
         OR json_extract(o.external_ids, '$.tvmaze') = json_extract(i.external_ids, '$.tvmaze'))
       AND (EXISTS (SELECT 1 FROM users u WHERE u.id = ?1 AND u.role IN ('owner', 'admin'))
         OR EXISTS (SELECT 1 FROM library_access la WHERE la.library_id = o.library_id AND la.user_id = ?1)))";

/// Item `i`'s genres; music without its own inherits them: a track its album's, else its artist's,
/// and an album its artist's (as an episode takes its show's colours).
pub(crate) const MUSIC_GENRES: &str = "CASE
    WHEN i.kind = 'track' AND i.genres = '[]' THEN coalesce(
        (SELECT a.genres FROM items a WHERE a.id = i.parent_id AND a.genres != '[]'),
        (SELECT r.genres FROM items a JOIN items r ON r.id = a.parent_id WHERE a.id = i.parent_id AND r.genres != '[]'),
        i.genres)
    WHEN i.kind = 'album' AND i.genres = '[]' THEN coalesce(
        (SELECT r.genres FROM items r WHERE r.id = i.parent_id AND r.genres != '[]'), i.genres)
    ELSE i.genres END";

/// The "Language of descriptions" of the user bound as `?1` (null: the server's).
const PERSON_LANGUAGE: &str = "(SELECT u.content_language FROM users u WHERE u.id = ?1)";

/// Item columns for the user bound as `?1`, with their language's title, summary and tagline
/// (needs the `s` and `tr` joins from [`item_select`]).
fn item_columns() -> String {
    let can_copy = crate::linked::copy::can_copy();
    let (track_gain, album_gain) = (crate::loudness::track_gain(), crate::loudness::album_gain());
    format!(
        "i.id, i.library_id, i.parent_id, i.kind, {} AS title, i.year, i.index_number, i.added_at,
    (SELECT count(*) FROM items c WHERE c.parent_id = i.id) AS child_count,
    {} AS overview, {MUSIC_GENRES} AS genres, i.air_date, i.external_ids, i.metadata_status,
    i.content_rating, i.min_age, i.rating_source, i.runtime, {} AS tagline, i.studios, i.scores, i.sort_title, i.locked, i.tags,
    (SELECT a.state FROM availability a WHERE a.item_id = i.id AND NOT {OWN_COPY}) AS stream_state,
    {} AS poster_url,
    CASE WHEN i.kind = 'episode' THEN (SELECT coalesce((SELECT nullif(t.title, '') FROM item_translations t WHERE t.item_id = g.id AND t.language = {PERSON_LANGUAGE}), g.title)
        FROM items p JOIN items g ON g.id = p.parent_id WHERE p.id = i.parent_id) END AS show_title,
    CASE WHEN i.kind = 'episode' THEN (SELECT p.index_number FROM items p WHERE p.id = i.parent_id) END AS season_number,
    CASE i.kind WHEN 'album' THEN (SELECT p.title FROM items p WHERE p.id = i.parent_id)
        WHEN 'track' THEN (SELECT g.title FROM items p JOIN items g ON g.id = p.parent_id WHERE p.id = i.parent_id) END AS artist_name,
    CASE WHEN i.kind = 'episode' THEN (SELECT {} FROM items p WHERE p.id = i.parent_id) END AS show_poster_url,
    CASE WHEN coalesce(i.local_backdrop, i.backdrop, i.backdrop_remote) IS NOT NULL OR i.link_backdrop = 1
         THEN '/api/v1/items/' || i.id || '/images/backdrop?v=' || i.local_mtime || '-' || coalesce(i.metadata_updated_at, '') || coalesce('&h=' || i.backdrop_hash, '') END AS backdrop_url,
    CASE WHEN i.kind = 'episode' THEN coalesce(
        (SELECT p.colors FROM items p WHERE p.id = i.parent_id),
        (SELECT g.colors FROM items p JOIN items g ON g.id = p.parent_id WHERE p.id = i.parent_id))
        -- An artist has no picture of its own: its latest album's colours.
        WHEN i.kind = 'artist' THEN coalesce(i.colors,
        (SELECT a.colors FROM items a WHERE a.parent_id = i.id AND a.colors IS NOT NULL ORDER BY a.year DESC LIMIT 1))
        -- A song has no picture of its own: its album's colours.
        WHEN i.kind = 'track' THEN coalesce(i.colors,
        (SELECT a.colors FROM items a WHERE a.id = i.parent_id))
        ELSE i.colors END AS colors,
    coalesce(s.position, 0.0) AS position, s.duration, {FILE_LENGTH} AS length,
    CASE WHEN i.kind = 'station' THEN (SELECT st.codec FROM stations st WHERE st.item_id = i.id) ELSE {FILE_AUDIO_CODEC} END AS audio_codec,
    CASE WHEN i.kind = 'station' THEN (SELECT st.bitrate * 1000 FROM stations st WHERE st.item_id = i.id) ELSE {FILE_BITRATE} END AS bitrate,
    CASE WHEN i.kind = 'station' THEN (SELECT st.url FROM stations st WHERE st.item_id = i.id) END AS stream_url,
    CASE WHEN i.kind = 'station' THEN (SELECT st.homepage FROM stations st WHERE st.item_id = i.id) END AS homepage,
    CASE WHEN i.kind = 'station' THEN (SELECT st.country FROM stations st WHERE st.item_id = i.id) END AS country,
    CASE WHEN i.kind = 'station' THEN (SELECT st.directory_id FROM stations st WHERE st.item_id = i.id) END AS directory_id,
    CASE WHEN i.kind = 'mix' THEN (SELECT m.rules FROM mixes m WHERE m.item_id = i.id) END AS mix_rules, {FILE_SAMPLE_RATE} AS sample_rate, {FILE_AUDIO_CHANNELS} AS audio_channels,
    {track_gain} AS track_gain, {album_gain} AS album_gain,
    {CAN_DOWNLOAD} AS can_download, {can_copy} AS can_copy, {MONITORED} AS monitored,
    {} AS watched,
    coalesce(s.play_count, 0) AS play_count,
    CASE WHEN i.kind IN ('show', 'season') THEN {PLAYED} ELSE s.last_played_at END AS last_played_at,
    CASE WHEN i.kind IN ('show', 'season', 'artist', 'album') THEN (SELECT count(*) {}) END AS unwatched_count",
        translated("title"),
        translated("overview"),
        translated("tagline"),
        poster_url("i"),
        poster_url("p"),
        watched_sql("?1"),
        unwatched_under!(),
    )
}

/// Whether item `i` is monitored, for an owner or admin bound as `?1`: as `GET /items/{id}/monitoring`
/// says (a show without a TVmaze id isn't, until it's monitored and gets one).
const MONITORED: &str = "CASE WHEN i.kind IN ('movie', 'show', 'album', 'artist')
        AND EXISTS (SELECT 1 FROM users u WHERE u.id = ?1 AND u.role IN ('owner', 'admin'))
    THEN CASE i.kind
        WHEN 'artist' THEN EXISTS (SELECT 1 FROM monitored_artists m
            WHERE m.mbid = json_extract(i.external_ids, '$.musicbrainz'))
        ELSE EXISTS (SELECT 1 FROM wanted w WHERE w.kind = i.kind AND w.monitor != 'none'
            AND w.provider = CASE i.kind WHEN 'movie' THEN 'tmdb' WHEN 'album' THEN 'musicbrainz' ELSE 'tvmaze' END
            AND w.provider_id = json_extract(i.external_ids, CASE i.kind WHEN 'movie' THEN '$.tmdb'
                WHEN 'album' THEN '$.musicbrainz' ELSE '$.tvmaze' END))
    END END";

/// Column `field` of `i` in the person's language (`tr`), unless an admin edited it by hand.
fn translated(field: &str) -> String {
    format!(
        "CASE WHEN instr(i.locked, '\"{field}\"') > 0 THEN i.{field} ELSE coalesce(nullif(tr.{field}, ''), i.{field}) END"
    )
}

/// Whether item `i` is watched by user `user` (a placeholder or an id), with their state of `i`
/// joined as `s`: a show or season once all its episodes are (Plex and others mark episodes only).
pub(crate) fn watched_sql(user: &str) -> String {
    let episodes = "FROM items d WHERE d.kind = 'episode' AND (d.parent_id = i.id OR d.parent_id IN (SELECT id FROM items WHERE parent_id = i.id))";
    format!(
        "CASE WHEN i.kind IN ('show', 'season') THEN EXISTS (SELECT 1 {episodes})
           AND NOT EXISTS (SELECT 1 {episodes} AND NOT EXISTS
             (SELECT 1 FROM user_item_state u WHERE u.item_id = d.id AND u.user_id = {user} AND u.watched = 1))
         ELSE coalesce(s.watched, 0) END"
    )
}

/// `SELECT` of items with the state of the user bound as `?1`; other parameters start at `?2`.
pub(crate) fn item_select(rest: &str) -> String {
    item_select_with("", rest)
}

/// [`item_select`] with more columns (`extra` starts with a comma), for rows that flatten an [`Item`].
pub(crate) fn item_select_with(extra: &str, rest: &str) -> String {
    format!(
        "SELECT {}{extra} FROM items i LEFT JOIN user_item_state s ON s.item_id = i.id AND s.user_id = ?1
         LEFT JOIN item_translations tr ON tr.item_id = i.id AND tr.language = {PERSON_LANGUAGE} {rest}",
        item_columns()
    )
}

/// An item the user may see; `404` otherwise.
pub(crate) async fn visible_item(
    state: &AppState,
    user: &CurrentUser,
    id: i64,
) -> Result<Item, ApiError> {
    let age = crate::parental::limits_filter("i", &user.user);
    // A hidden streaming title (no playable release) is for admins (from its library's filter);
    // while its first check runs, its page opens for anyone who can see the library.
    let shown = if library::is_admin(user) {
        "1"
    } else {
        "(i.unavailable = 0 OR EXISTS (SELECT 1 FROM availability a WHERE a.item_id = i.id
            AND a.state = 'pending'))"
    };
    let item: Item = sqlx::query_as(sqlx::AssertSqlSafe(item_select(&format!(
        "WHERE i.id = ?2 AND {shown} AND {age}"
    ))))
    .bind(user.user.id)
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError::NotFound)?;
    library::visible_library(state, user, item.library_id).await?;
    Ok(item)
}

/// Top-level items of a library (movies, shows, artists or videos), by title or newest first.
#[utoipa::path(
    operation_id = "list_library_items",
    get,
    path = "/libraries/{id}/items",
    tag = "items",
    params(("id" = i64, Path, description = "Library id"), ItemQuery),
    responses((status = 200, body = ItemPage), (status = 404, body = crate::error::Problem))
)]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiQuery(query): ApiQuery<ItemQuery>,
) -> Result<Json<ItemPage>, ApiError> {
    library::visible_library(&state, &current, id).await?;
    let limit = query.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let offset = query.offset.unwrap_or(0).max(0);
    let (q, genre, unwatched, fresh) = listing_values(&query);
    let filter = listing_filter(&current, &query);

    let total: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT count(*) FROM items i WHERE {filter}"
    )))
    .bind(current.user.id)
    .bind(id)
    .bind(&q)
    .bind(&genre)
    .bind(unwatched)
    .bind(fresh)
    .fetch_one(&state.db)
    .await?;
    let order = order_by(
        query.sort.unwrap_or(ItemSort::Title),
        query.order,
        query.rating_source,
    );
    let items = sqlx::query_as(sqlx::AssertSqlSafe(item_select(&format!(
        "WHERE {filter} ORDER BY {order} LIMIT ?7 OFFSET ?8"
    ))))
    .bind(current.user.id)
    .bind(id)
    .bind(&q)
    .bind(&genre)
    .bind(unwatched)
    .bind(fresh)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(ItemPage { items, total }))
}

/// A group of a library listing, for the jump bar.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct JumpGroup {
    /// `#`, `A`–`Z`, `1990s`, `8`, `2026`, `Unknown`, `Unrated` or `Never`.
    pub label: String,
    /// Position of the group's first title in the listing (as `offset` in it).
    pub offset: i64,
    /// Titles in the group.
    pub count: i64,
}

/// Where each group of a listing starts (letters for titles, decades for years…), for the same
/// search, sort, order and filters as the listing, in display order.
#[utoipa::path(
    operation_id = "library_items_index",
    get,
    path = "/libraries/{id}/items/index",
    tag = "items",
    params(("id" = i64, Path, description = "Library id"), ItemQuery),
    responses((status = 200, body = Vec<JumpGroup>), (status = 404, body = crate::error::Problem))
)]
pub async fn index(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiQuery(query): ApiQuery<ItemQuery>,
) -> Result<Json<Vec<JumpGroup>>, ApiError> {
    library::visible_library(&state, &current, id).await?;
    let (q, genre, unwatched, fresh) = listing_values(&query);
    let sort = query.sort.unwrap_or(ItemSort::Title);
    // Rows numbered in the listing's exact order, so offsets line up with its pages.
    let groups = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT label, min(n) - 1 AS offset, count(*) AS count FROM (
           SELECT {} AS label, row_number() OVER (ORDER BY {}) AS n FROM items i WHERE {}
         ) GROUP BY label ORDER BY offset",
        group_label(sort, query.rating_source),
        order_by(sort, query.order, query.rating_source),
        listing_filter(&current, &query)
    )))
    .bind(current.user.id)
    .bind(id)
    .bind(&q)
    .bind(&genre)
    .bind(unwatched)
    .bind(fresh)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(groups))
}

/// Genres of a library's titles, with how many titles have each, most used first.
#[utoipa::path(
    operation_id = "list_library_genres",
    get,
    path = "/libraries/{id}/genres",
    tag = "items",
    params(("id" = i64, Path, description = "Library id")),
    responses((status = 200, body = Vec<super::stats::Count>), (status = 404, body = crate::error::Problem))
)]
pub async fn genres(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Vec<super::stats::Count>>, ApiError> {
    library::visible_library(&state, &current, id).await?;
    let rows: Vec<(String, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT g.value, count(*) FROM items i, json_each(i.genres) g
         WHERE i.library_id = ? AND i.parent_id IS NULL AND {} AND {}
         GROUP BY g.value ORDER BY count(*) DESC, g.value",
        library::shown("i"),
        crate::parental::limits_filter("i", &current.user)
    )))
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(
        rows.into_iter()
            .map(|(label, count)| super::stats::Count { label, count })
            .collect(),
    ))
}

/// One item with its files.
#[utoipa::path(
    operation_id = "get_item",
    get,
    path = "/items/{id}",
    tag = "items",
    params(("id" = i64, Path, description = "Item id")),
    responses((status = 200, body = ItemDetail), (status = 404, body = crate::error::Problem))
)]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<ItemDetail>, ApiError> {
    let item = visible_item(&state, &current, id).await?;
    let kind = item.kind;
    let files = crate::linked::files(&state, id).await?;
    let credits = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT c.person_id, p.name, c.role, c.character, {PERSON_PHOTO_URL} AS photo_url
         FROM item_credits c JOIN people p ON p.id = c.person_id
         WHERE c.item_id = ?
         ORDER BY CASE c.role WHEN 'actor' THEN 0 WHEN 'creator' THEN 1 WHEN 'director' THEN 2 ELSE 3 END, c.position"
    )))
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    #[allow(clippy::type_complexity)]
    let (poster, backdrop, nfo, match_confidence, notes, alternative, match_checked, saved): (
        Option<String>,
        Option<String>,
        Option<String>,
        Option<i64>,
        Option<String>,
        Option<String>,
        bool,
        Option<String>,
    ) = sqlx::query_as(
        "SELECT local_poster, local_backdrop, local_nfo, match_confidence, match_notes,
                match_alternative, match_checked, match_saved_to FROM items WHERE id = ?",
    )
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    let (match_notes, match_alternative) = match_verdict(notes, alternative);
    // The top-level item (a show, for a season or an episode) holds the availability.
    let stream: Option<StreamInfo> = sqlx::query_as(
        "SELECT a.state, a.quality, a.seeders, a.checked_at FROM availability a
         WHERE a.item_id = coalesce(
             (SELECT g.id FROM items p JOIN items g ON g.id = p.parent_id WHERE p.id = (SELECT parent_id FROM items WHERE id = ?1)),
             (SELECT parent_id FROM items WHERE id = ?1),
             ?1)",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    let family_genres = family_genres(&state.db, id).await?;
    let file_name = |path: Option<String>| {
        path.map(|p| match p.strip_prefix("embedded:") {
            Some(_) => "embedded in the first track".to_owned(),
            None => std::path::Path::new(&p)
                .file_name()
                .map_or(p.clone(), |n| n.to_string_lossy().into_owned()),
        })
    };
    Ok(Json(ItemDetail {
        item,
        files,
        credits,
        local_files: LocalFileNames {
            poster: file_name(poster),
            backdrop: file_name(backdrop),
            nfo: file_name(nfo),
        },
        match_confidence,
        match_notes,
        match_checked,
        match_alternative,
        match_saved_to: file_name(saved),
        stream,
        family_genres,
        trailer: super::trailers::of(&state, id, kind).await?,
    }))
}

/// A track's album's then artist's genres, or an album's artist's, each once (any case).
async fn family_genres(db: &sqlx::SqlitePool, id: i64) -> Result<Vec<String>, ApiError> {
    let rows: Vec<(i64, i64, String)> = sqlx::query_as(
        "SELECT 0, g.key, g.value FROM items i JOIN items p ON p.id = i.parent_id, json_each(p.genres) g
         WHERE i.id = ?1 AND i.kind IN ('track', 'album')
         UNION ALL
         SELECT 1, g.key, g.value FROM items i JOIN items p ON p.id = i.parent_id JOIN items r ON r.id = p.parent_id, json_each(r.genres) g
         WHERE i.id = ?1 AND i.kind = 'track'
         ORDER BY 1, 2",
    )
    .bind(id)
    .fetch_all(db)
    .await?;
    let mut seen = std::collections::HashSet::new();
    Ok(rows
        .into_iter()
        .map(|(_, _, genre)| genre)
        .filter(|genre| seen.insert(genre.to_lowercase()))
        .collect())
}

/// Direct children of an item, by number then title.
#[utoipa::path(
    operation_id = "list_item_children",
    get,
    path = "/items/{id}/children",
    tag = "items",
    params(("id" = i64, Path, description = "Item id")),
    responses((status = 200, body = Vec<Item>), (status = 404, body = crate::error::Problem))
)]
pub async fn children(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Vec<Item>>, ApiError> {
    visible_item(&state, &current, id).await?;
    let children = sqlx::query_as(sqlx::AssertSqlSafe(item_select(&format!(
        "WHERE i.parent_id = ?2 AND {} ORDER BY i.index_number IS NULL, i.index_number, i.sort_title, i.id",
        crate::parental::limits_filter("i", &current.user)
    ))))
    .bind(current.user.id)
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(children))
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct PlayableQuery {
    /// Random order across everything (default: album order).
    #[serde(default)]
    pub shuffle: bool,
}

/// A track or video to queue, with the album and artist it belongs to.
#[derive(Debug, Clone, Serialize, ToSchema, sqlx::FromRow)]
pub struct Playable {
    #[serde(flatten)]
    #[sqlx(flatten)]
    pub item: Item,
    pub album: Option<String>,
    pub album_id: Option<i64>,
    pub artist: Option<String>,
    pub artist_id: Option<i64>,
}

/// Most items `/playable` returns.
// shortcut: a bigger library plays a 1000-item window (shuffle samples 1000 at random); paging the
// queue would lift it.
const PLAYABLE_LIMIT: i64 = 1000;

/// The tracks and videos under `scope` (SQL on `i`, its album `al` and artist `ar`, `?2` bound).
async fn playable(
    state: &AppState,
    current: &CurrentUser,
    scope: &str,
    id: i64,
    shuffle: bool,
) -> Result<Vec<Playable>, ApiError> {
    let order = if shuffle {
        "random()"
    } else {
        "ar.sort_title IS NULL, ar.sort_title, al.year IS NULL, al.year, al.sort_title,
         i.index_number IS NULL, i.index_number, i.sort_title, i.id"
    };
    let rows = sqlx::query_as(sqlx::AssertSqlSafe(item_select_with(
        ", al.title AS album, al.id AS album_id, ar.title AS artist, ar.id AS artist_id",
        &format!(
            "LEFT JOIN items al ON al.id = i.parent_id AND al.kind = 'album'
             LEFT JOIN items ar ON ar.id = al.parent_id AND ar.kind = 'artist'
             WHERE i.kind IN ('track', 'video') AND {scope} AND {}
             ORDER BY {order} LIMIT {PLAYABLE_LIMIT}",
            crate::parental::limits_filter("i", &current.user)
        ),
    )))
    .bind(current.user.id)
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(rows)
}

/// The tracks and videos of an item, to play or queue: an artist's songs album by album, an
/// album's in order, a track or video itself. At most 1000.
#[utoipa::path(
    operation_id = "item_playable",
    get,
    path = "/items/{id}/playable",
    tag = "items",
    params(("id" = i64, Path, description = "Item id"), PlayableQuery),
    responses((status = 200, body = Vec<Playable>), (status = 404, body = crate::error::Problem))
)]
pub async fn item_playable(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiQuery(query): ApiQuery<PlayableQuery>,
) -> Result<Json<Vec<Playable>>, ApiError> {
    visible_item(&state, &current, id).await?;
    let scope = "(i.id = ?2 OR i.parent_id = ?2 OR al.parent_id = ?2)";
    Ok(Json(
        playable(&state, &current, scope, id, query.shuffle).await?,
    ))
}

/// A song's lyrics, from its file: a `.lrc` or `.txt` beside it, else its embedded tag. Synced
/// lines when they carry timestamps. 404 when it has none.
#[utoipa::path(
    operation_id = "item_lyrics",
    get,
    path = "/items/{id}/lyrics",
    tag = "items",
    params(("id" = i64, Path, description = "Item id")),
    responses(
        (status = 200, body = crate::library::lyrics::Lyrics),
        (status = 404, body = crate::error::Problem)
    )
)]
pub async fn item_lyrics(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<crate::library::lyrics::Lyrics>, ApiError> {
    visible_item(&state, &current, id).await?;
    let path = song_file(&state, id).await?;
    own_lyrics(&state, id, path)
        .await?
        .map(Json)
        .ok_or(ApiError::NotFound)
}

/// The newest file of a song.
async fn song_file(state: &AppState, id: i64) -> Result<String, ApiError> {
    sqlx::query_scalar("SELECT path FROM played_files WHERE item_id = ? AND path IS NOT NULL")
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError::NotFound)
}

/// The lyrics a song already has: beside it, in its tags, on its linked server (`path` is then
/// only a name), or kept by the server.
pub(crate) async fn own_lyrics(
    state: &AppState,
    id: i64,
    path: String,
) -> Result<Option<crate::library::lyrics::Lyrics>, ApiError> {
    use crate::library::lyrics;
    let on_link = !std::path::Path::new(&path).is_absolute();
    if on_link && let Some(found) = crate::linked::lyrics(state, id).await? {
        return Ok(Some(found));
    }
    let fs = crate::share::Blocking::new(&state.shares);
    let kept = lyrics::kept(&state.metadata.images_dir, id);
    Ok(tokio::task::spawn_blocking(move || {
        let beside = (!on_link).then(|| lyrics::read(&fs, std::path::Path::new(&path)));
        beside.flatten().or_else(|| {
            std::fs::read_to_string(kept)
                .ok()
                .and_then(|text| lyrics::parse(&text))
        })
    })
    .await
    .map_err(anyhow::Error::from)?)
}

/// A song's lyrics, downloaded from LRCLIB when it has none of its own, and kept where the
/// library keeps artwork: beside the song (`.lrc` synced, `.txt` plain), else in the server's
/// data folder (also when the song's folder can't be written), or not at all.
#[utoipa::path(
    operation_id = "fetch_item_lyrics",
    post,
    path = "/items/{id}/lyrics",
    tag = "items",
    params(("id" = i64, Path, description = "Item id")),
    responses(
        (status = 200, body = crate::library::lyrics::Lyrics),
        (status = 404, body = crate::error::Problem),
        (status = 502, body = crate::error::Problem)
    )
)]
pub async fn fetch_item_lyrics(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<crate::library::lyrics::Lyrics>, ApiError> {
    use crate::library::{artwork, lyrics};
    visible_item(&state, &current, id).await?;
    let path = song_file(&state, id).await?;
    if let Some(found) = own_lyrics(&state, id, path.clone()).await? {
        return Ok(Json(found));
    }
    let (title, album, artist, seconds): (String, Option<String>, Option<String>, Option<f64>) =
        sqlx::query_as(
            "SELECT i.title, al.title, ar.title,
                    (SELECT CAST(json_extract(f.probe, '$.duration') AS REAL) FROM played_files f
                     WHERE f.item_id = i.id)
             FROM items i
             LEFT JOIN items al ON al.id = i.parent_id AND al.kind = 'album'
             LEFT JOIN items ar ON ar.id = al.parent_id AND ar.kind = 'artist'
             WHERE i.id = ? AND i.kind = 'track'",
        )
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError::NotFound)?;
    let song = lyrics::Song {
        title,
        artist,
        album,
        seconds,
    };
    let text = lyrics::lrclib(&state.metadata.http, &song)
        .await
        .map_err(|e| {
            tracing::warn!(item = id, error = %e, "LRCLIB lookup failed");
            ApiError::Rejected(
                StatusCode::BAD_GATEWAY,
                "LRCLIB can't be reached right now".into(),
            )
        })?;
    let not_found = || {
        ApiError::Rejected(
            StatusCode::NOT_FOUND,
            "No lyrics found for this song".into(),
        )
    };
    let text = text.ok_or_else(not_found)?;
    let found = lyrics::parse(&text).ok_or_else(not_found)?;

    let settings = artwork::settings_of_item(&state.db, id).await?;
    let beside = std::path::Path::new(&path).with_extension(if found.synced.is_some() {
        "lrc"
    } else {
        "txt"
    });
    let written = settings.storage == artwork::ArtworkStorage::Media
        && beside.is_absolute()
        && artwork::write_ours(
            &state.db,
            &state.shares,
            &beside,
            settings.library_id,
            id,
            "lyrics",
            text.as_bytes(),
        )
        .await
        .unwrap_or_else(|e| {
            tracing::warn!(path = %beside.display(), error = %e, "lyrics not written beside the song");
            false
        });
    if !written && settings.storage != artwork::ArtworkStorage::None {
        let kept = lyrics::kept(&state.metadata.images_dir, id);
        if let Some(dir) = kept.parent() {
            tokio::fs::create_dir_all(dir)
                .await
                .map_err(anyhow::Error::from)?;
        }
        tokio::fs::write(&kept, &text)
            .await
            .map_err(anyhow::Error::from)?;
    }
    Ok(Json(found))
}

/// All the tracks or videos of a library, to play or shuffle: music by artist, album and track,
/// videos by title. At most 1000.
#[utoipa::path(
    operation_id = "library_playable",
    get,
    path = "/libraries/{id}/playable",
    tag = "items",
    params(("id" = i64, Path, description = "Library id"), PlayableQuery),
    responses((status = 200, body = Vec<Playable>), (status = 404, body = crate::error::Problem))
)]
pub async fn library_playable(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiQuery(query): ApiQuery<PlayableQuery>,
) -> Result<Json<Vec<Playable>>, ApiError> {
    library::visible_library(&state, &current, id).await?;
    Ok(Json(
        playable(&state, &current, "i.library_id = ?2", id, query.shuffle).await?,
    ))
}

/// Items to queue, by id.
#[derive(Debug, Deserialize, ToSchema)]
pub struct PlayableIds {
    /// 1 to 500 track or video ids, in queue order.
    pub ids: Vec<i64>,
}

/// These tracks and videos, in the order given, to queue (another app's queue moved here): the
/// ones the person may not see, or that aren't tracks or videos, are left out.
#[utoipa::path(
    operation_id = "playable_by_ids",
    post,
    path = "/items/playable",
    tag = "items",
    request_body = PlayableIds,
    responses((status = 200, body = Vec<Playable>), (status = 400, body = crate::error::Problem))
)]
pub async fn playable_by_ids(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<PlayableIds>,
) -> Result<Json<Vec<Playable>>, ApiError> {
    if !(1..=500).contains(&body.ids.len()) {
        return Err(ApiError::BadRequest("ids must hold 1 to 500 items".into()));
    }
    Ok(Json(playable_ids(&state, &current, &body.ids).await?))
}

/// These tracks and videos in the order given, without the ones `current` may not see.
pub(crate) async fn playable_ids(
    state: &AppState,
    current: &CurrentUser,
    ids: &[i64],
) -> Result<Vec<Playable>, ApiError> {
    let json = serde_json::to_string(ids).expect("ids serialize");
    let rows: Vec<Playable> = sqlx::query_as(sqlx::AssertSqlSafe(item_select_with(
        ", al.title AS album, al.id AS album_id, ar.title AS artist, ar.id AS artist_id",
        &format!(
            "LEFT JOIN items al ON al.id = i.parent_id AND al.kind = 'album'
             LEFT JOIN items ar ON ar.id = al.parent_id AND ar.kind = 'artist'
             WHERE i.kind IN ('track', 'video') AND i.id IN (SELECT value FROM json_each(?2)) AND {}",
            library::item_visible("i", current)
        ),
    )))
    .bind(current.user.id)
    .bind(json)
    .fetch_all(&state.db)
    .await?;
    let found: std::collections::HashMap<i64, Playable> =
        rows.into_iter().map(|p| (p.item.id, p)).collect();
    // The queue's order, an item queued twice included.
    Ok(ids.iter().filter_map(|id| found.get(id).cloned()).collect())
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ImageQuery {
    /// Desired width in pixels; rounded up to 48, 96, 160, 240, 320, 480, 640, 960, 1280 or 1920.
    /// Resized images are WebP when `Accept` includes `image/webp`, else JPEG.
    pub width: Option<u32>,
}

/// An item's poster or backdrop.
#[utoipa::path(
    operation_id = "get_item_image",
    get,
    path = "/items/{id}/images/{kind}",
    tag = "items",
    params(
        ("id" = i64, Path, description = "Item id"),
        ("kind" = String, Path, description = "`poster` or `backdrop`"),
        ImageQuery,
    ),
    responses(
        (status = 200, description = "Image (WebP or JPEG when resized); for music with no picture at all, a drawn SVG cover with its name", content_type = "image/jpeg"),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn image(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath((id, kind)): ApiPath<(i64, String)>,
    ApiQuery(query): ApiQuery<ImageQuery>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    visible_item(&state, &current, id).await?;
    let kind = match kind.as_str() {
        "poster" => "poster",
        "backdrop" => "backdrop",
        _ => return Err(ApiError::NotFound),
    };
    if crate::linked::passes_on(&state, current.user.id, id, kind).await? {
        return Err(ApiError::NotFound);
    }
    let webp = images::wants_webp(&headers);
    let (bytes, content_type) = image_file(&state, id, kind, query.width, webp)
        .await?
        .ok_or(ApiError::NotFound)?;
    // A drawn cover is no picture to blur.
    if content_type != "image/svg+xml" {
        crate::library::pictures::hash_served(&state, id, kind, &bytes).await?;
    }
    Ok((
        [
            (header::CONTENT_TYPE, content_type),
            (header::CACHE_CONTROL, "private, max-age=604800"),
            (header::VARY, "Accept"),
        ],
        bytes,
    )
        .into_response())
}

/// The file to serve for an item's `kind` image: the owner's own artwork first (read-only;
/// resized copies and extracted album art go to the server cache), then the stored copy.
pub(crate) async fn image_file(
    state: &AppState,
    id: i64,
    kind: &str,
    width: Option<u32>,
    webp: bool,
) -> Result<Option<(Vec<u8>, &'static str)>, ApiError> {
    let ffmpeg = webp.then_some(state.transcoder.ffmpeg.as_path());
    #[allow(clippy::type_complexity)]
    let (item_kind, local, stored, remote, version, title): (
        ItemKind,
        Option<String>,
        Option<String>,
        Option<String>,
        i64,
        String,
    ) = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT kind, local_{kind}, {kind}, {kind}_remote, local_mtime, title FROM items WHERE id = ?"
    )))
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    let cache = state.metadata.images_dir.join(id.to_string());
    if let Some(local) = local {
        let source = match local.strip_prefix("embedded:") {
            Some(track) => {
                let target = cache.join(format!("embedded-{version}.img"));
                let exists = tokio::fs::try_exists(&target).await.unwrap_or(false);
                let (track, out) = (std::path::PathBuf::from(track), target.clone());
                let fs = crate::share::Blocking::new(&state.shares);
                let ok = exists
                    || tokio::task::spawn_blocking(move || {
                        images::extract_embedded(&fs, &track, &out)
                    })
                    .await
                    .map_err(anyhow::Error::from)?
                    .unwrap_or(false);
                ok.then_some(target)
            }
            // Artwork next to media on a share: a copy in the cache, read once per version.
            None if crate::share::is_share(&local) => {
                let ext = std::path::Path::new(&local)
                    .extension()
                    .map_or_else(|| "img".into(), |e| e.to_string_lossy().to_lowercase());
                let copy = cache.join(format!("local-{kind}-{version}.{ext}"));
                if !tokio::fs::try_exists(&copy).await.unwrap_or(false) {
                    match state.shares.read(&local, 32 << 20).await {
                        Ok(bytes) => {
                            tokio::fs::create_dir_all(&cache)
                                .await
                                .map_err(anyhow::Error::from)?;
                            tokio::fs::write(&copy, bytes)
                                .await
                                .map_err(anyhow::Error::from)?;
                        }
                        Err(e) => {
                            tracing::debug!(path = local, error = %e, "share artwork unavailable")
                        }
                    }
                }
                Some(copy)
            }
            None => Some(std::path::PathBuf::from(local)),
        };
        if let Some(source) = source
            && let Some((path, content_type)) = images::local_variant(
                &cache,
                &source,
                &format!("local-{kind}"),
                version,
                width,
                ffmpeg,
            )
            .await?
        {
            return Ok(Some((read(&path).await?, content_type)));
        }
    }
    if let Some(file) = stored
        && let Some((path, content_type)) =
            images::variant(&state.metadata.images_dir, id, &file, width, ffmpeg).await?
    {
        return Ok(Some((read(&path).await?, content_type)));
    }
    // A title here only through a linked server: its image there, stored here per the library.
    if let Some(bytes) = crate::linked::artwork(state, id, kind).await? {
        // Whole this once; resized from the stored copy from then on.
        let content_type = content_type_of(&bytes);
        return Ok(Some((bytes, content_type)));
    }
    if matches!(item_kind, ItemKind::Episode | ItemKind::Video) && kind == "poster" {
        return file_frame(state, id, width, webp).await;
    }
    // Not stored (the library keeps no artwork): from the provider, through a memory cache.
    let Some(url) = remote else {
        let music = matches!(
            item_kind,
            ItemKind::Artist | ItemKind::Album | ItemKind::Track
        );
        return Ok((music && kind == "poster").then(|| (drawn_cover(&title), "image/svg+xml")));
    };
    let bytes = state
        .metadata
        .remote_image(&url, width, ffmpeg)
        .await
        .map_err(|e| {
            tracing::debug!(error = format!("{e:#}"), "remote image unavailable");
            ApiError::NotFound
        })?;
    Ok(bytes.map(|(bytes, webp)| {
        let content_type = match (webp, width) {
            (true, _) => "image/webp",
            (false, Some(_)) => "image/jpeg",
            (false, None) => content_type_of(&bytes),
        };
        (bytes.to_vec(), content_type)
    }))
}

/// A square cover for music with no picture: its name, on a gradient whose colour comes from the
/// name (the same every time).
pub(crate) fn drawn_cover(title: &str) -> Vec<u8> {
    let hash = title.bytes().fold(2_166_136_261_u32, |h, b| {
        (h ^ u32::from(b)).wrapping_mul(16_777_619)
    });
    let (from, to) = (hash % 360, (hash % 360 + 40) % 360);
    // Words on up to 4 lines of about 14 characters; what doesn't fit ends in "…".
    let mut lines: Vec<String> = Vec::new();
    for word in title.split_whitespace() {
        match lines.last_mut() {
            Some(line) if line.chars().count() + 1 + word.chars().count() <= 14 => {
                line.push(' ');
                line.push_str(word);
            }
            _ => lines.push(word.to_owned()),
        }
    }
    if lines.len() > 4 {
        lines.truncate(4);
        lines[3].push('…');
    }
    let escape = |s: &str| {
        s.replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
            .replace('"', "&quot;")
    };
    let first = 600 - 56 - 72 * (lines.len().max(1) as i32 - 1);
    let text: String = lines
        .iter()
        .enumerate()
        .map(|(i, line)| {
            format!(
                r#"<tspan x="48" y="{}">{}</tspan>"#,
                first + 72 * i as i32,
                escape(line)
            )
        })
        .collect();
    format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl({from},45%,38%)"/><stop offset="1" stop-color="hsl({to},55%,16%)"/></linearGradient></defs><rect width="600" height="600" fill="url(#g)"/><text font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" font-size="64" font-weight="700" fill="white">{text}</text></svg>"#
    )
    .into_bytes()
}

/// A frame of an episode's or a clip's newest file, made on the first request; else an episode's
/// show backdrop.
async fn file_frame(
    state: &AppState,
    id: i64,
    width: Option<u32>,
    webp: bool,
) -> Result<Option<(Vec<u8>, &'static str)>, ApiError> {
    let ffmpeg = webp.then_some(state.transcoder.ffmpeg.as_path());
    let file: Option<(i64, String, Option<f64>)> = sqlx::query_as(
        "SELECT id, path, json_extract(probe, '$.duration') FROM media_files
         WHERE item_id = ? ORDER BY id DESC LIMIT 1",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    if let Some((file_id, path, duration)) = file {
        let images_dir = &state.metadata.images_dir;
        let name = format!("frame-{file_id}.jpg");
        let made = images::frame(
            &state.transcoder.ffmpeg,
            &images::item_dir(images_dir, id),
            &name,
            std::path::Path::new(&state.shares.input(&path)),
            duration,
        )
        .await
        .unwrap_or_else(|e| {
            tracing::warn!(
                item_id = id,
                error = format!("{e:#}"),
                "cannot make a frame"
            );
            false
        });
        if made
            && let Some((path, content_type)) =
                images::variant(images_dir, id, &name, width, ffmpeg).await?
        {
            return Ok(Some((read(&path).await?, content_type)));
        }
    }
    let show: Option<i64> = sqlx::query_scalar(
        "SELECT s.parent_id FROM items e JOIN items s ON s.id = e.parent_id WHERE e.id = ?",
    )
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .flatten();
    match show {
        Some(show) => Box::pin(image_file(state, show, "backdrop", width, webp)).await,
        None => Ok(None),
    }
}

async fn read(path: &std::path::Path) -> Result<Vec<u8>, ApiError> {
    Ok(tokio::fs::read(path).await.map_err(anyhow::Error::from)?)
}

fn content_type_of(bytes: &[u8]) -> &'static str {
    match image::guess_format(bytes) {
        Ok(image::ImageFormat::Png) => "image/png",
        Ok(image::ImageFormat::WebP) => "image/webp",
        _ => "image/jpeg",
    }
}

fn matchable(kind: ItemKind) -> Result<(), ApiError> {
    match kind {
        ItemKind::Movie | ItemKind::Show | ItemKind::Artist | ItemKind::Album => Ok(()),
        _ => Err(ApiError::BadRequest(
            "only movies, shows, artists and albums can be matched".into(),
        )),
    }
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct RefreshQuery {
    /// `missing` (default): fill in what's absent. `replace`: fetch everything again.
    #[param(inline)]
    pub mode: Option<metadata::RefreshMode>,
}

/// How many items a refresh queued.
#[derive(Debug, Serialize, ToSchema)]
pub struct Queued {
    pub items: u64,
}

/// Queues a refresh and starts the metadata agent.
pub(crate) async fn queue(
    state: &AppState,
    scope: metadata::RefreshScope,
    query: RefreshQuery,
) -> Result<(StatusCode, Json<Queued>), ApiError> {
    let items = metadata::queue_refresh(&state.db, scope, query.mode.unwrap_or_default()).await?;
    state.metadata.request();
    Ok((StatusCode::ACCEPTED, Json(Queued { items })))
}

/// Refreshes an item's metadata (and a show's seasons and episodes), keeping its match.
#[utoipa::path(
    operation_id = "refresh_item_metadata",
    post,
    path = "/items/{id}/metadata/refresh",
    tag = "items",
    params(("id" = i64, Path, description = "Item id"), RefreshQuery),
    responses(
        (status = 202, description = "Refresh queued", body = Queued),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn refresh(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
    ApiQuery(query): ApiQuery<RefreshQuery>,
) -> Result<(StatusCode, Json<Queued>), ApiError> {
    let item = visible_item(&state, &current, id).await?;
    matchable(item.kind)?;
    queue(&state, metadata::RefreshScope::Item(id), query).await
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct MoveItems {
    /// Movies, shows or albums, all of the target library's kind.
    pub items: Vec<i64>,
    pub library_id: i64,
    /// One of the library's folders (its path); its first by default.
    pub folder: Option<String>,
}

/// Moves titles to another library of their kind: their files go to its folder under the same
/// path, names kept, and each title keeps its watched state, history and playlists. A title
/// whose place is taken there stays where it was, and says why.
#[utoipa::path(
    operation_id = "move_items",
    post,
    path = "/items/move",
    tag = "items",
    request_body = MoveItems,
    responses(
        (status = 200, description = "How each title went", body = Vec<library::move_title::Moved>),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn move_items(
    State(state): State<AppState>,
    _: Admin,
    ApiJson(body): ApiJson<MoveItems>,
) -> Result<Json<Vec<library::move_title::Moved>>, ApiError> {
    if body.items.is_empty() || body.items.len() > 1000 {
        return Err(ApiError::BadRequest(
            "choose between 1 and 1000 titles".into(),
        ));
    }
    let (kind, source): (String, String) =
        sqlx::query_as("SELECT kind, source FROM libraries WHERE id = ?")
            .bind(body.library_id)
            .fetch_optional(&state.db)
            .await?
            .ok_or(ApiError::NotFound)?;
    if source != "folders" {
        return Err(ApiError::BadRequest(
            "titles only move to a library of folders".into(),
        ));
    }
    let folder: (i64, String) = sqlx::query_as(
        "SELECT id, path FROM library_folders WHERE library_id = ?1 AND (?2 IS NULL OR path = ?2)
         ORDER BY id LIMIT 1",
    )
    .bind(body.library_id)
    .bind(&body.folder)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| ApiError::BadRequest("that folder isn't one of the library's".into()))?;
    for id in &body.items {
        let (item_kind, parent): (String, Option<i64>) =
            sqlx::query_as("SELECT kind, parent_id FROM items WHERE id = ?")
                .bind(id)
                .fetch_optional(&state.db)
                .await?
                .ok_or(ApiError::NotFound)?;
        let movable = library::move_title::library_kind_of(&item_kind) == Some(kind.as_str())
            && (item_kind == "album" || parent.is_none());
        if !movable {
            return Err(ApiError::BadRequest(
                "only movies, shows and albums move, each to a library of its kind".into(),
            ));
        }
    }
    let mut seen = std::collections::HashSet::new();
    let items: Vec<i64> = body
        .items
        .into_iter()
        .filter(|id| seen.insert(*id))
        .collect();
    Ok(Json(
        library::move_title::move_titles(&state, &items, body.library_id, folder).await?,
    ))
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct MatchRequest {
    /// TMDB id (movies), TVmaze id (shows) or MusicBrainz id (artists, albums).
    pub provider_id: String,
}

/// Matches an item to an exact provider entry.
#[utoipa::path(
    operation_id = "match_item",
    put,
    path = "/items/{id}/metadata/match",
    tag = "items",
    params(("id" = i64, Path, description = "Item id")),
    request_body = MatchRequest,
    responses(
        (status = 200, body = ItemDetail),
        (status = 400, description = "Unknown provider id or item kind", body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn match_item(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<MatchRequest>,
) -> Result<Json<ItemDetail>, ApiError> {
    let item = visible_item(&state, &current, id).await?;
    matchable(item.kind)?;
    let provider_id = body.provider_id.trim();
    if item.kind == ItemKind::Movie
        && metadata::provider_settings(&state.db)
            .await?
            .tmdb_key
            .is_none()
    {
        return Err(ApiError::BadRequest(
            "set a TMDB API key to match movies".into(),
        ));
    }
    if !state
        .metadata
        .match_exact(id, item.kind, provider_id)
        .await?
    {
        return Err(ApiError::BadRequest(format!(
            "the provider does not know id {provider_id}"
        )));
    }
    // Next to the media, so the fix outlives this database (best effort: failures are logged).
    state.metadata.save_fix(id).await?;
    state.metadata.request(); // a show's seasons and episodes follow
    get(State(state), current, ApiPath(id)).await
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct CandidatesQuery {
    /// What to search for (default: the item's title).
    pub q: Option<String>,
    /// Release or first-air year, to rank candidates.
    pub year: Option<i64>,
}

/// Provider entries an item could be matched to, best first, the current match marked (admins).
#[utoipa::path(
    operation_id = "match_candidates",
    get,
    path = "/items/{id}/metadata/candidates",
    tag = "items",
    params(("id" = i64, Path, description = "Item id"), CandidatesQuery),
    responses(
        (status = 200, body = Vec<MatchCandidate>),
        (status = 400, description = "Not a matchable kind, or no TMDB key for movies", body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
        (status = 502, description = "The provider could not be reached", body = crate::error::Problem),
    )
)]
pub async fn candidates(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
    ApiQuery(query): ApiQuery<CandidatesQuery>,
) -> Result<Json<Vec<MatchCandidate>>, ApiError> {
    let item = visible_item(&state, &current, id).await?;
    matchable(item.kind)?;
    let q = query
        .q
        .as_deref()
        .map(str::trim)
        .filter(|q| !q.is_empty())
        .unwrap_or(&item.title)
        .to_owned();
    let found = state
        .metadata
        .candidates_for(id, item.kind, &q, query.year)
        .await
        .map_err(|e| {
            tracing::warn!(error = format!("{e:#}"), "match search failed");
            ApiError::Rejected(
                StatusCode::BAD_GATEWAY,
                format!("the provider could not be searched: {e}"),
            )
        })?
        .ok_or_else(|| ApiError::BadRequest("set a TMDB API key to match movies".into()))?;
    let current_id: Option<String> =
        sqlx::query_scalar("SELECT provider_id FROM items WHERE id = ?")
            .bind(id)
            .fetch_one(&state.db)
            .await?;
    Ok(Json(
        found
            .into_iter()
            .map(|m| MatchCandidate {
                current: current_id.as_deref() == Some(m.provider_id.as_str()),
                provider_id: m.provider_id,
                title: m.title,
                year: m.year,
                poster_url: m.poster_url,
                overview: m.overview,
            })
            .collect(),
    ))
}

/// Marks an item's current match as right, so it leaves the list of doubtful matches, and
/// saves it next to the media like a fix (admins).
#[utoipa::path(
    operation_id = "confirm_match",
    post,
    path = "/items/{id}/metadata/confirm",
    tag = "items",
    params(("id" = i64, Path, description = "Item id")),
    responses((status = 200, body = ItemDetail), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem))
)]
pub async fn confirm_match(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<ItemDetail>, ApiError> {
    let item = visible_item(&state, &current, id).await?;
    matchable(item.kind)?;
    sqlx::query("UPDATE items SET match_checked = 1 WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    state.metadata.save_fix(id).await?;
    get(State(state), current, ApiPath(id)).await
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct SetRating {
    /// Certification as shown, e.g. `PG` or `12`.
    pub content_rating: String,
    /// Minimum age (0 to 21); derived from the rating when omitted.
    pub min_age: Option<i64>,
}

fn ratable(kind: ItemKind) -> Result<(), ApiError> {
    match kind {
        ItemKind::Movie | ItemKind::Show => Ok(()),
        _ => Err(ApiError::BadRequest(
            "only movies and shows have content ratings".into(),
        )),
    }
}

/// Sets a movie's or show's rating by hand (admins). Providers never replace it.
#[utoipa::path(
    operation_id = "set_item_rating",
    put,
    path = "/items/{id}/rating",
    tag = "items",
    params(("id" = i64, Path, description = "Item id")),
    request_body = SetRating,
    responses(
        (status = 200, body = Item),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn set_rating(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<SetRating>,
) -> Result<Json<Item>, ApiError> {
    let item = visible_item(&state, &current, id).await?;
    ratable(item.kind)?;
    let rating = body.content_rating.trim();
    if !(1..=20).contains(&rating.chars().count()) {
        return Err(ApiError::BadRequest(
            "content_rating must be 1 to 20 characters".into(),
        ));
    }
    let age = body
        .min_age
        .or_else(|| crate::metadata::ratings::min_age(rating))
        .ok_or_else(|| {
            ApiError::BadRequest(format!("unknown rating {rating:?}; give min_age too"))
        })?;
    if !(0..=21).contains(&age) {
        return Err(ApiError::BadRequest("min_age must be 0 to 21".into()));
    }
    sqlx::query(
        "UPDATE items SET content_rating = ?, min_age = ?, rating_source = 'manual'
         WHERE id = ?",
    )
    .bind(rating)
    .bind(age)
    .bind(id)
    .execute(&state.db)
    .await?;
    Ok(Json(visible_item(&state, &current, id).await?))
}

/// Drops a manual rating; the provider's rating is fetched again.
#[utoipa::path(
    operation_id = "reset_item_rating",
    delete,
    path = "/items/{id}/rating",
    tag = "items",
    params(("id" = i64, Path, description = "Item id")),
    responses(
        (status = 200, body = Item),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn reset_rating(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Item>, ApiError> {
    let item = visible_item(&state, &current, id).await?;
    ratable(item.kind)?;
    sqlx::query(
        "UPDATE items SET content_rating = NULL, min_age = NULL, rating_source = NULL,
                          details_status = 'pending'
         WHERE id = ?",
    )
    .bind(id)
    .execute(&state.db)
    .await?;
    // Read before the refresh starts: a quick one would answer with the provider's rating already.
    let reset = visible_item(&state, &current, id).await?;
    state.metadata.request();
    Ok(Json(reset))
}

#[cfg(test)]
mod length_tests {
    use super::{
        FILE_AUDIO_CHANNELS, FILE_AUDIO_CODEC, FILE_BITRATE, FILE_LENGTH, FILE_SAMPLE_RATE,
    };

    /// A database with `n` songs, without files.
    async fn items(n: i64) -> sqlx::SqlitePool {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!().run(&pool).await.unwrap();
        sqlx::query(
            "INSERT INTO libraries (id, name, kind, created_at) VALUES (1, 'm', 'music', '')",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query("INSERT INTO library_folders (id, library_id, path) VALUES (1, 1, '/m')")
            .execute(&pool)
            .await
            .unwrap();
        for id in 1..=n {
            sqlx::query("INSERT INTO items (id, library_id, kind, title, sort_title, match_key, metadata_status, added_at) VALUES (?1, 1, 'track', '', '', ?1, 'none', '')")
                .bind(id)
                .execute(&pool)
                .await
                .unwrap();
        }
        pool
    }

    #[tokio::test]
    async fn length_is_the_newest_files_probed_duration_or_null() {
        let pool = items(5).await;
        // Item 1: two files, the newer one counts; item 2: a whole number; item 3: not probed;
        // item 4: a probe without a duration; item 5: no file.
        for (id, item, probe) in [
            (1, 1, Some(r#"{"duration": 100.5}"#)),
            (2, 1, Some(r#"{"duration": 222.25}"#)),
            (3, 2, Some(r#"{"duration": 180}"#)),
            (4, 3, None),
            (5, 4, Some(r#"{"streams": []}"#)),
        ] {
            sqlx::query("INSERT INTO media_files (id, item_id, probe, library_id, folder_id, path, size, modified_at, added_at) VALUES (?1, ?2, ?3, 1, 1, ?1, 1, 1, '')")
                .bind(id)
                .bind(item)
                .bind(probe)
                .execute(&pool)
                .await
                .unwrap();
        }
        let length = |item: i64| {
            let pool = pool.clone();
            async move {
                sqlx::query_scalar::<_, Option<f64>>(sqlx::AssertSqlSafe(format!(
                    "SELECT {FILE_LENGTH} FROM (SELECT ? AS id) i"
                )))
                .bind(item)
                .fetch_one(&pool)
                .await
                .unwrap()
            }
        };
        assert_eq!(length(1).await, Some(222.25));
        assert_eq!(length(2).await, Some(180.0));
        assert_eq!(length(3).await, None);
        assert_eq!(length(4).await, None);
        assert_eq!(length(5).await, None);
    }

    #[tokio::test]
    async fn audio_codec_and_bitrate_come_from_the_newest_files_probe() {
        let pool = items(5).await;
        // Item 1: an MP3 replaced by a FLAC; item 2: probed without audio or bitrate; item 3: no file.
        for (id, item, probe) in [
            (1, 1, r#"{"bitrate": 320000, "audio": [{"codec": "mp3"}]}"#),
            (
                2,
                1,
                r#"{"bitrate": 1411200, "audio": [{"codec": "flac", "sample_rate": 44100, "channels": 2}, {"codec": "aac"}]}"#,
            ),
            (3, 2, r#"{"audio": []}"#),
        ] {
            sqlx::query("INSERT INTO media_files (id, item_id, probe, library_id, folder_id, path, size, modified_at, added_at) VALUES (?1, ?2, ?3, 1, 1, ?1, 1, 1, '')")
                .bind(id)
                .bind(item)
                .bind(probe)
                .execute(&pool)
                .await
                .unwrap();
        }
        let read = |item: i64| {
            let pool = pool.clone();
            async move {
                sqlx::query_as::<_, (Option<String>, Option<i64>, Option<i64>, Option<i64>)>(sqlx::AssertSqlSafe(format!(
                    "SELECT {FILE_AUDIO_CODEC}, {FILE_BITRATE}, {FILE_SAMPLE_RATE}, {FILE_AUDIO_CHANNELS} FROM (SELECT ? AS id) i"
                )))
                .bind(item)
                .fetch_one(&pool)
                .await
                .unwrap()
            }
        };
        assert_eq!(
            read(1).await,
            (Some("flac".into()), Some(1_411_200), Some(44_100), Some(2))
        );
        assert_eq!(read(2).await, (None, None, None, None));
        assert_eq!(read(3).await, (None, None, None, None));
    }
}

#[cfg(test)]
mod sort_tests {
    use super::{ItemSort, SortOrder, group_label, order_by};

    /// `group_label` evaluated in SQLite for one row.
    async fn label(sort: ItemSort, sort_title: &str, year: Option<i64>, scores: &str) -> String {
        let pool = sqlx::SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "SELECT {} FROM (SELECT ? AS sort_title, ? AS year, ? AS scores, 0 AS id, 0 AS added_at) i",
            group_label(sort, None)
        )))
        .bind(sort_title)
        .bind(year)
        .bind(scores)
        .fetch_one(&pool)
        .await
        .map(|row| sqlx::Row::get::<String, _>(&row, 0))
        .unwrap()
    }

    #[tokio::test]
    async fn titles_group_by_letter_years_by_decade_ratings_out_of_ten() {
        assert_eq!(label(ItemSort::Title, "matrix", None, "[]").await, "M");
        assert_eq!(
            label(ItemSort::Title, "2001 a space odyssey", None, "[]").await,
            "#"
        );
        assert_eq!(label(ItemSort::Title, "école", None, "[]").await, "#");
        assert_eq!(label(ItemSort::Year, "x", Some(1994), "[]").await, "1990s");
        assert_eq!(label(ItemSort::Year, "x", None, "[]").await, "Unknown");
        let scores = r#"[{"source":"rotten_tomatoes","value":87,"max":100},{"source":"tmdb","value":7.1,"max":10}]"#;
        assert_eq!(label(ItemSort::Rating, "x", None, scores).await, "8");
        assert_eq!(label(ItemSort::Rating, "x", None, "[]").await, "Unrated");
    }

    #[test]
    fn each_sort_has_its_natural_order_and_missing_values_last() {
        assert_eq!(
            order_by(ItemSort::Title, None, None),
            "i.sort_title ASC, i.year ASC, i.id ASC"
        );
        assert_eq!(
            order_by(ItemSort::Title, Some(SortOrder::Desc), None),
            "i.sort_title DESC, i.year DESC, i.id DESC"
        );
        assert_eq!(
            order_by(ItemSort::Year, None, None),
            "i.year DESC NULLS LAST, i.sort_title, i.id"
        );
        assert_eq!(
            order_by(ItemSort::Year, Some(SortOrder::Asc), None),
            "i.year ASC NULLS LAST, i.sort_title, i.id"
        );
        for sort in [ItemSort::Added, ItemSort::Rating, ItemSort::Played] {
            assert!(order_by(sort, None, None).contains(" DESC NULLS LAST, i.sort_title, i.id"));
        }
    }
}
