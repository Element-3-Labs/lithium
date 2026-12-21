//! Server overview for administrators: what the collection holds, its quality, and what
//! people watch.

use std::collections::HashMap;
use std::time::Duration;

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::api::items::poster_url as poster;
use crate::auth::Admin;
use crate::error::{ApiError, ApiPath, ApiQuery};
use crate::playback::decide::Method;

/// A label and how many have it.
#[derive(Debug, Serialize, ToSchema, PartialEq)]
pub struct Count {
    pub label: String,
    pub count: i64,
}

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct LibraryTotals {
    pub id: i64,
    pub name: String,
    pub kind: String,
    /// Top-level items: movies, shows, artists or videos.
    pub items: i64,
    pub files: i64,
    /// Bytes.
    pub size: i64,
    /// Seconds of playable content.
    pub seconds: f64,
}

/// A disk holding library folders.
#[derive(Debug, Serialize, ToSchema)]
pub struct Disk {
    pub folders: Vec<String>,
    /// Bytes.
    pub total: u64,
    pub available: u64,
}

/// A title to show with its poster.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct Title {
    pub id: i64,
    pub kind: String,
    pub title: String,
    /// The show, for an episode.
    pub show: Option<String>,
    pub poster_url: Option<String>,
    pub added_at: String,
}

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct PersonCount {
    pub id: i64,
    pub name: String,
    /// Movies and shows with this person.
    pub count: i64,
}

/// An item to fix.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct Example {
    pub item_id: i64,
    pub title: String,
}

/// Something that needs a look: `unmatched`, `no_poster` or `unreadable`.
#[derive(Debug, Serialize, ToSchema)]
pub struct Attention {
    pub kind: String,
    pub count: i64,
    /// Up to 20.
    pub examples: Vec<Example>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Stats {
    /// Items by kind: `movie`, `show`, `season`, `episode`, `artist`, `album`, `track`, `video`.
    pub counts: Vec<Count>,
    pub libraries: Vec<LibraryTotals>,
    /// Seconds of playable content in all libraries.
    pub total_seconds: f64,
    /// Bytes in all libraries.
    pub total_size: i64,
    pub disks: Vec<Disk>,
    pub recently_added: Vec<Title>,
    /// Files, and how many of them have media info (the breakdowns count only those).
    pub files: i64,
    pub analysed: i64,
    /// Video files (not music) by resolution, codec, HDR, first audio track, container.
    pub resolutions: Vec<Count>,
    pub video_codecs: Vec<Count>,
    pub hdr: Vec<Count>,
    pub audio_formats: Vec<Count>,
    pub channels: Vec<Count>,
    pub containers: Vec<Count>,
    /// Bits per second, over video files.
    pub bitrate_average: Option<f64>,
    pub bitrate_max: Option<i64>,
    pub genres: Vec<Count>,
    /// Movies and shows by release decade (`1990`).
    pub decades: Vec<Count>,
    pub actors: Vec<PersonCount>,
    pub directors: Vec<PersonCount>,
    pub attention: Vec<Attention>,
}

/// `4K`, `1080p`, `720p` or `SD`, by width or height so wide films count as their class.
pub fn resolution(width: i64, height: i64) -> &'static str {
    if width >= 3200 || height >= 2000 {
        "4K"
    } else if width >= 1800 || height >= 1000 {
        "1080p"
    } else if width >= 1200 || height >= 700 {
        "720p"
    } else {
        "SD"
    }
}

/// A readable audio format, `Atmos` added when the profile says so.
pub fn audio_format(codec: &str, profile: Option<&str>) -> String {
    let profile = profile.unwrap_or("");
    let name = match codec {
        "truehd" => "TrueHD".to_owned(),
        "eac3" => "Dolby Digital Plus".to_owned(),
        "ac3" => "Dolby Digital".to_owned(),
        "dts" if profile.contains("DTS:X") => "DTS:X".to_owned(),
        "dts" if profile.contains("MA") => "DTS-HD MA".to_owned(),
        "dts" => "DTS".to_owned(),
        "aac" => "AAC".to_owned(),
        "flac" => "FLAC".to_owned(),
        "opus" => "Opus".to_owned(),
        "mp3" => "MP3".to_owned(),
        "vorbis" => "Vorbis".to_owned(),
        c if c.starts_with("pcm_") => "PCM".to_owned(),
        c => c.to_uppercase(),
    };
    if profile.contains("Atmos") {
        format!("{name} Atmos")
    } else {
        name
    }
}

/// `Mono`, `Stereo`, `5.1`, `7.1` or `n channels`.
pub fn channel_layout(channels: i64) -> String {
    match channels {
        1 => "Mono".into(),
        2 => "Stereo".into(),
        6 => "5.1".into(),
        8 => "7.1".into(),
        n => format!("{n} channels"),
    }
}

/// Adds `count` to `label`, keeping first-seen order; sorted by count at the end.
fn tally(counts: &mut Vec<Count>, label: String, count: i64) {
    match counts.iter_mut().find(|c| c.label == label) {
        Some(c) => c.count += count,
        None => counts.push(Count { label, count }),
    }
}

fn sorted(mut counts: Vec<Count>) -> Vec<Count> {
    counts.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.label.cmp(&b.label)));
    counts
}

/// Files of movie, show and other libraries (not music, whose covers look like video).
const VIDEO_FILES: &str =
    "SELECT f.probe FROM media_files f JOIN libraries l ON l.id = f.library_id
     WHERE l.kind != 'music' AND f.probe IS NOT NULL";

async fn counts(db: &SqlitePool, sql: &str) -> Result<Vec<Count>, ApiError> {
    let rows: Vec<(String, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .fetch_all(db)
        .await?;
    Ok(rows
        .into_iter()
        .map(|(label, count)| Count { label, count })
        .collect())
}

/// Collection statistics (administrators).
#[utoipa::path(get, path = "/stats", operation_id = "server_stats", tag = "server",
    responses((status = 200, body = Stats), (status = 403, body = crate::error::Problem)))]
pub async fn stats(State(state): State<AppState>, _: Admin) -> Result<Json<Stats>, ApiError> {
    let db = &state.db;

    let counts_by_kind = counts(
        db,
        "SELECT kind, count(*) FROM items GROUP BY kind ORDER BY kind",
    )
    .await?;
    let libraries: Vec<LibraryTotals> = sqlx::query_as(
        "WITH d AS (
           SELECT i.library_id, sum(coalesce(
             (SELECT json_extract(f.probe, '$.duration') FROM played_files f WHERE f.item_id = i.id),
             i.runtime * 60, 0)) AS seconds
           FROM items i WHERE i.kind IN ('movie', 'episode', 'track', 'video') GROUP BY i.library_id)
         SELECT l.id, l.name, l.kind,
           (SELECT count(*) FROM items i WHERE i.library_id = l.id AND i.parent_id IS NULL) AS items,
           (SELECT count(*) FROM media_files f WHERE f.library_id = l.id) AS files,
           (SELECT coalesce(sum(size), 0) FROM media_files f WHERE f.library_id = l.id) AS size,
           CAST(coalesce(d.seconds, 0) AS REAL) AS seconds
         FROM libraries l LEFT JOIN d ON d.library_id = l.id ORDER BY l.name",
    )
    .fetch_all(db)
    .await?;
    let recently_added: Vec<Title> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT i.id, i.kind, i.title,
           (SELECT s.title FROM items se JOIN items s ON s.id = se.parent_id WHERE se.id = i.parent_id) AS show,
           {} AS poster_url, i.added_at
         FROM items i WHERE i.kind IN ('movie', 'episode', 'album', 'video')
         ORDER BY i.added_at DESC, i.id DESC LIMIT 12",
        poster("i")
    )))
    .fetch_all(db)
    .await?;
    let (files, analysed): (i64, i64) =
        sqlx::query_as("SELECT count(*), count(probe) FROM media_files")
            .fetch_one(db)
            .await?;

    // One row per video file: first picture stream and first audio stream.
    // Width, height, codec, HDR kind.
    #[allow(clippy::type_complexity)]
    let video: Vec<(Option<i64>, Option<i64>, Option<String>, Option<String>)> =
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT json_extract(v.value, '$.width'), json_extract(v.value, '$.height'),
                    json_extract(v.value, '$.codec'), json_extract(v.value, '$.hdr')
             FROM ({VIDEO_FILES}) f, json_each(f.probe, '$.video') v
             WHERE v.key = (SELECT min(v2.key) FROM json_each(f.probe, '$.video') v2
                            WHERE json_extract(v2.value, '$.codec') NOT IN ('mjpeg', 'png', 'bmp'))"
        )))
        .fetch_all(db)
        .await?;
    let (mut resolutions, mut video_codecs, mut hdr) = (Vec::new(), Vec::new(), Vec::new());
    for (width, height, codec, kind) in video {
        tally(
            &mut resolutions,
            resolution(width.unwrap_or(0), height.unwrap_or(0)).into(),
            1,
        );
        tally(
            &mut video_codecs,
            codec.unwrap_or_default().to_uppercase(),
            1,
        );
        tally(&mut hdr, kind.unwrap_or_else(|| "SDR".into()), 1);
    }
    let audio: Vec<(Option<String>, Option<String>, Option<i64>)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT json_extract(f.probe, '$.audio[0].codec'), json_extract(f.probe, '$.audio[0].profile'),
                json_extract(f.probe, '$.audio[0].channels')
         FROM ({VIDEO_FILES}) f WHERE json_extract(f.probe, '$.audio[0].codec') IS NOT NULL"
    )))
    .fetch_all(db)
    .await?;
    let (mut audio_formats, mut channels) = (Vec::new(), Vec::new());
    for (codec, profile, count) in audio {
        tally(
            &mut audio_formats,
            audio_format(&codec.unwrap_or_default(), profile.as_deref()),
            1,
        );
        if let Some(count) = count {
            tally(&mut channels, channel_layout(count), 1);
        }
    }
    let containers = counts(
        db,
        &format!(
            "SELECT upper(json_extract(f.probe, '$.container')) AS c, count(*) FROM ({VIDEO_FILES}) f
             WHERE c IS NOT NULL GROUP BY c ORDER BY count(*) DESC, c"
        ),
    )
    .await?;
    let (bitrate_average, bitrate_max): (Option<f64>, Option<i64>) = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT CAST(avg(json_extract(f.probe, '$.bitrate')) AS REAL), max(json_extract(f.probe, '$.bitrate'))
         FROM ({VIDEO_FILES}) f"
    )))
    .fetch_one(db)
    .await?;

    let genres = counts(
        db,
        "SELECT g.value, count(*) FROM items i, json_each(i.genres) g
         WHERE i.kind IN ('movie', 'show') GROUP BY g.value ORDER BY count(*) DESC, g.value LIMIT 10",
    )
    .await?;
    let decades = counts(
        db,
        "SELECT CAST(year / 10 * 10 AS TEXT), count(*) FROM items
         WHERE kind IN ('movie', 'show') AND year IS NOT NULL GROUP BY year / 10 ORDER BY year / 10",
    )
    .await?;
    let people = |role: &'static str| {
        sqlx::query_as::<_, PersonCount>(
            "SELECT p.id, p.name, count(DISTINCT c.item_id) AS count
             FROM item_credits c JOIN people p ON p.id = c.person_id JOIN items i ON i.id = c.item_id
             WHERE c.role = ? AND i.kind IN ('movie', 'show')
             GROUP BY p.id ORDER BY count DESC, p.name LIMIT 10",
        )
        .bind(role)
        .fetch_all(db)
    };
    let actors = people("actor").await?;
    let directors = people("director").await?;

    let mut attention = Vec::new();
    for (kind, from) in [
        (
            "unmatched",
            "FROM items i WHERE i.kind IN ('movie', 'show', 'artist', 'album') AND i.metadata_status = 'failed'",
        ),
        (
            "no_poster",
            "FROM items i WHERE i.kind IN ('movie', 'show', 'album') AND i.metadata_status = 'matched'
               AND coalesce(i.local_poster, i.poster, i.poster_remote) IS NULL",
        ),
        (
            "unreadable",
            "FROM media_files f JOIN items i ON i.id = f.item_id WHERE f.probe_error IS NOT NULL",
        ),
    ] {
        let count: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT count(*) {from}")))
            .fetch_one(db)
            .await?;
        if count == 0 {
            continue;
        }
        let examples: Vec<Example> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT DISTINCT i.id AS item_id, i.title {from} ORDER BY i.title LIMIT 20"
        )))
        .fetch_all(db)
        .await?;
        attention.push(Attention {
            kind: kind.into(),
            count,
            examples,
        });
    }

    let folders: Vec<String> = sqlx::query_scalar("SELECT DISTINCT path FROM library_folders")
        .fetch_all(db)
        .await?;

    Ok(Json(Stats {
        counts: counts_by_kind,
        total_seconds: libraries.iter().map(|l| l.seconds).sum(),
        total_size: libraries.iter().map(|l| l.size).sum(),
        libraries,
        disks: disks(&state.shares, folders).await,
        recently_added,
        files,
        analysed,
        resolutions: sorted(resolutions),
        video_codecs: sorted(video_codecs),
        hdr: sorted(hdr),
        audio_formats: sorted(audio_formats),
        channels: sorted(channels),
        containers,
        bitrate_average,
        bitrate_max,
        genres,
        decades,
        actors,
        directors,
        attention,
    }))
}

/// Space on the disks holding `folders`, network shares included (their file server says); a
/// folder that can't be read in 2 s (an unplugged disk, an unreachable share) is left out.
async fn disks(shares: &crate::share::Shares, folders: Vec<String>) -> Vec<Disk> {
    let mut disks: Vec<Disk> = Vec::new();
    for folder in folders {
        let space = tokio::time::timeout(Duration::from_secs(2), shares.space(&folder)).await;
        let Ok(Ok((total, available))) = space else {
            continue;
        };
        // Same totals and free space: the same disk.
        match disks
            .iter_mut()
            .find(|d| d.total == total && d.available == available)
        {
            Some(disk) => disk.folders.push(folder),
            None => disks.push(Disk {
                folders: vec![folder],
                total,
                available,
            }),
        }
    }
    disks
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct ActivityQuery {
    /// Days of history, 1–365 (default 30).
    pub days: Option<u32>,
}

/// Someone playing something now.
#[derive(Debug, Serialize, ToSchema)]
pub struct NowPlaying {
    pub user_id: i64,
    pub user: String,
    pub item_id: i64,
    pub kind: String,
    pub title: String,
    /// The show, for an episode.
    pub show: Option<String>,
    pub season: Option<i64>,
    pub episode: Option<i64>,
    /// The album and its artist, for a song, with their ids (for links).
    pub album: Option<String>,
    pub album_id: Option<i64>,
    pub artist: Option<String>,
    pub artist_id: Option<i64>,
    pub poster_url: Option<String>,
    /// Seconds.
    pub position: f64,
    pub duration: f64,
    /// `direct` when the file plays as is.
    pub method: Method,
}

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct Day {
    /// `YYYY-MM-DD` (UTC).
    pub date: String,
    pub plays: i64,
    /// Seconds watched.
    pub seconds: f64,
}

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct TopTitle {
    pub id: i64,
    pub kind: String,
    pub title: String,
    pub poster_url: Option<String>,
    /// An album's artist.
    pub artist: Option<String>,
    pub plays: i64,
    pub seconds: f64,
}

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct TopUser {
    pub id: i64,
    pub name: String,
    pub plays: i64,
    pub seconds: f64,
}

#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct TopDevice {
    /// The device's name, as it signed in.
    pub name: String,
    pub plays: i64,
    pub seconds: f64,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Activity {
    pub now_playing: Vec<NowPlaying>,
    /// Every day of the period, oldest first, including days without plays.
    pub days: Vec<Day>,
    /// Movies and shows; episodes count under their show.
    pub top_titles: Vec<TopTitle>,
    /// Albums; tracks count under their album.
    pub top_albums: Vec<TopTitle>,
    pub top_users: Vec<TopUser>,
    /// The devices played on (plays since devices were recorded).
    pub top_devices: Vec<TopDevice>,
}

/// What people watch (administrators).
#[utoipa::path(get, path = "/stats/activity", operation_id = "server_activity", tag = "server",
    params(ActivityQuery),
    responses((status = 200, body = Activity), (status = 403, body = crate::error::Problem)))]
pub async fn activity(
    State(state): State<AppState>,
    _: Admin,
    ApiQuery(query): ApiQuery<ActivityQuery>,
) -> Result<Json<Activity>, ApiError> {
    let db = &state.db;
    let days = query.days.unwrap_or(30).clamp(1, 365);
    let since = format!("-{} days", days - 1);

    #[allow(clippy::type_complexity)]
    let playing: Vec<(
        i64,
        String,
        i64,
        String,
        String,
        Option<String>,
        Option<i64>,
        Option<i64>,
        Option<String>,
        Option<i64>,
        Option<String>,
        Option<i64>,
        Option<String>,
        f64,
        f64,
    )> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT p.user_id, u.display_name, i.id, i.kind, i.title, s.title, se.index_number,
                    i.index_number, al.title, al.id, ar.title, ar.id, coalesce({}, {}, {}), p.last_position, p.duration
             FROM plays p JOIN users u ON u.id = p.user_id JOIN items i ON i.id = p.item_id
             LEFT JOIN items se ON se.id = i.parent_id AND i.kind = 'episode'
             LEFT JOIN items s ON s.id = se.parent_id
             -- A song shows its album's cover (tracks have none of their own).
             LEFT JOIN items al ON al.id = i.parent_id AND i.kind = 'track'
             LEFT JOIN items ar ON ar.id = al.parent_id AND ar.kind = 'artist'
             WHERE julianday(p.updated_at) > julianday('now', '-60 seconds')
               -- A person's latest play of each item (an offline report or a second device can
               -- leave another recent row), and of each device: the song or episode before the
               -- one that plays now isn't playing anymore.
               AND NOT EXISTS (SELECT 1 FROM plays q WHERE q.user_id = p.user_id
                   AND (q.item_id = p.item_id OR q.device IS p.device)
                   AND (q.updated_at, q.id) > (p.updated_at, p.id))
             ORDER BY p.updated_at DESC",
        poster("s"),
        poster("al"),
        poster("i"),
    )))
    .fetch_all(db)
    .await?;
    // Conversion sessions, by person and item; anything else plays the file directly.
    let mut methods = HashMap::new();
    for session in state.transcoder.active() {
        let item: Option<i64> = sqlx::query_scalar("SELECT item_id FROM media_files WHERE id = ?")
            .bind(session.file_id)
            .fetch_optional(db)
            .await?;
        if let Some(item) = item {
            methods.insert((session.user_id, item), session.method);
        }
    }
    let now_playing = playing
        .into_iter()
        .map(
            |(
                user_id,
                user,
                item_id,
                kind,
                title,
                show,
                season,
                episode,
                album,
                album_id,
                artist,
                artist_id,
                poster_url,
                position,
                duration,
            )| {
                NowPlaying {
                    method: methods
                        .get(&(user_id, item_id))
                        .copied()
                        .unwrap_or(Method::Direct),
                    user_id,
                    user,
                    item_id,
                    kind,
                    title,
                    show,
                    season,
                    episode,
                    album,
                    album_id,
                    artist,
                    artist_id,
                    poster_url,
                    position,
                    duration,
                }
            },
        )
        .collect();

    let days: Vec<Day> = sqlx::query_as(
        "WITH RECURSIVE d(day) AS (
           SELECT date('now', ?1) UNION ALL SELECT date(day, '+1 day') FROM d WHERE day < date('now'))
         SELECT d.day AS date, count(p.id) AS plays, CAST(coalesce(sum(p.seconds), 0) AS REAL) AS seconds
         FROM d LEFT JOIN plays p ON date(p.started_at) = d.day GROUP BY d.day ORDER BY d.day",
    )
    .bind(&since)
    .fetch_all(db)
    .await?;
    let top_titles: Vec<TopTitle> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "WITH p AS (
           SELECT p.seconds, CASE WHEN i.kind = 'episode'
             THEN coalesce((SELECT se.parent_id FROM items se WHERE se.id = i.parent_id), i.id)
             ELSE i.id END AS title_id
           FROM plays p JOIN items i ON i.id = p.item_id
           WHERE p.started_at >= date('now', ?1) AND i.kind != 'track')
         SELECT t.id, t.kind, t.title, {} AS poster_url, NULL AS artist, count(*) AS plays,
                CAST(sum(p.seconds) AS REAL) AS seconds
         FROM p JOIN items t ON t.id = p.title_id
         GROUP BY t.id ORDER BY seconds DESC, plays DESC LIMIT 10",
        poster("t")
    )))
    .bind(&since)
    .fetch_all(db)
    .await?;
    let top_albums: Vec<TopTitle> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT a.id, a.kind, a.title, {} AS poster_url, ar.title AS artist, count(*) AS plays,
                CAST(sum(p.seconds) AS REAL) AS seconds
         FROM plays p JOIN items i ON i.id = p.item_id AND i.kind = 'track'
         JOIN items a ON a.id = i.parent_id
         LEFT JOIN items ar ON ar.id = a.parent_id AND ar.kind = 'artist'
         WHERE p.started_at >= date('now', ?1)
         GROUP BY a.id ORDER BY seconds DESC, plays DESC LIMIT 10",
        poster("a")
    )))
    .bind(&since)
    .fetch_all(db)
    .await?;
    let top_users: Vec<TopUser> = sqlx::query_as(
        "SELECT u.id, u.display_name AS name, count(*) AS plays, CAST(sum(p.seconds) AS REAL) AS seconds
         FROM plays p JOIN users u ON u.id = p.user_id WHERE p.started_at >= date('now', ?1)
         GROUP BY u.id ORDER BY seconds DESC, plays DESC LIMIT 10",
    )
    .bind(&since)
    .fetch_all(db)
    .await?;

    let top_devices: Vec<TopDevice> = sqlx::query_as(
        "SELECT device AS name, count(*) AS plays, CAST(sum(seconds) AS REAL) AS seconds
         FROM plays WHERE started_at >= date('now', ?1) AND device IS NOT NULL
         GROUP BY device ORDER BY seconds DESC, plays DESC LIMIT 10",
    )
    .bind(&since)
    .fetch_all(db)
    .await?;

    Ok(Json(Activity {
        now_playing,
        days,
        top_titles,
        top_albums,
        top_users,
        top_devices,
    }))
}

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct HistoryQuery {
    /// Only the plays started before this time (the last `started_at` of the previous page).
    pub before: Option<String>,
}

/// One play in a person's history.
#[derive(Debug, Serialize, ToSchema, sqlx::FromRow)]
pub struct HistoryEntry {
    pub item_id: i64,
    pub kind: String,
    pub title: String,
    /// An episode's show, or a song's album, with its id (for its link).
    pub parent: Option<String>,
    pub parent_id: Option<i64>,
    /// RFC 3339, UTC.
    pub started_at: String,
    /// Seconds watched, and the title's length.
    pub seconds: f64,
    pub duration: f64,
    /// The device's name, when known.
    pub device: Option<String>,
    /// `direct`, `remux` or `transcode`, when known.
    pub method: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct PersonHistory {
    pub id: i64,
    pub name: String,
    /// Newest first, 100 at a time.
    pub plays: Vec<HistoryEntry>,
}

/// What one person played, newest first, 100 plays at a time (admins).
#[utoipa::path(get, path = "/stats/people/{id}", operation_id = "person_history", tag = "server",
    params(("id" = i64, Path, description = "User id"), HistoryQuery),
    responses((status = 200, body = PersonHistory), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn history(
    State(state): State<AppState>,
    _: Admin,
    ApiPath(id): ApiPath<i64>,
    ApiQuery(query): ApiQuery<HistoryQuery>,
) -> Result<Json<PersonHistory>, ApiError> {
    let name: String = sqlx::query_scalar("SELECT display_name FROM users WHERE id = ?")
        .bind(id)
        .fetch_optional(&state.db)
        .await?
        .ok_or(ApiError::NotFound)?;
    let plays = sqlx::query_as(
        "SELECT p.item_id, i.kind, i.title,
                CASE i.kind WHEN 'episode' THEN show.title WHEN 'track' THEN parent.title END AS parent,
                CASE i.kind WHEN 'episode' THEN show.id WHEN 'track' THEN parent.id END AS parent_id,
                p.started_at, p.seconds, p.duration, p.device, p.method
         FROM plays p JOIN items i ON i.id = p.item_id
         LEFT JOIN items parent ON parent.id = i.parent_id
         LEFT JOIN items show ON show.id = parent.parent_id AND show.kind = 'show'
         WHERE p.user_id = ?1 AND (?2 IS NULL OR p.started_at < ?2)
         ORDER BY p.started_at DESC, p.id DESC LIMIT 100",
    )
    .bind(id)
    .bind(query.before)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(PersonHistory { id, name, plays }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wide_films_count_in_their_resolution_class() {
        assert_eq!(resolution(3840, 1600), "4K");
        assert_eq!(resolution(1920, 800), "1080p");
        assert_eq!(resolution(1280, 534), "720p");
        assert_eq!(resolution(720, 576), "SD");
        assert_eq!(resolution(0, 0), "SD");
    }

    #[test]
    fn audio_formats_read_like_the_box() {
        assert_eq!(
            audio_format("truehd", Some("Dolby TrueHD + Dolby Atmos")),
            "TrueHD Atmos"
        );
        assert_eq!(
            audio_format("eac3", Some("Dolby Digital Plus + Dolby Atmos")),
            "Dolby Digital Plus Atmos"
        );
        assert_eq!(audio_format("dts", Some("DTS-HD MA")), "DTS-HD MA");
        assert_eq!(audio_format("dts", Some("DTS-HD MA + DTS:X")), "DTS:X");
        assert_eq!(audio_format("dts", None), "DTS");
        assert_eq!(audio_format("pcm_s24le", None), "PCM");
        assert_eq!(audio_format("alac", None), "ALAC");
        assert_eq!(channel_layout(6), "5.1");
        assert_eq!(channel_layout(3), "3 channels");
    }

    #[test]
    fn tallies_merge_labels_and_sort_by_count() {
        let mut counts = Vec::new();
        tally(&mut counts, "HEVC".into(), 1);
        tally(&mut counts, "H264".into(), 1);
        tally(&mut counts, "HEVC".into(), 1);
        assert_eq!(
            sorted(counts),
            vec![
                Count {
                    label: "HEVC".into(),
                    count: 2
                },
                Count {
                    label: "H264".into(),
                    count: 1
                },
            ]
        );
    }
}
