//! Wanted movies, shows and albums: status from the library, automatic search, RSS and grabbing.

use std::collections::{BTreeMap, HashMap, VecDeque};
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

use anyhow::Result;
use serde::Serialize;
use sqlx::SqlitePool;
use sqlx::types::Json as DbJson;
use tracing::{info, warn};

use crate::acquire::budget::Origin;
use utoipa::ToSchema;

use super::decide::{self, Existing, ProfileRules};
use super::indexer::{Release, SearchQuery};
use super::quality;
use super::release::{self, ReleaseInfo};
use super::torrents::{AddError, NewDownload, Target};
use crate::AppState;
use crate::auth::NOW;
use crate::metadata::tvmaze;

/// Episode lists older than this are fetched again.
const EPISODES_STALE_HOURS: i64 = 24;
/// A season with at least this many searchable episodes is searched as a pack first.
const PACK_FROM: usize = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
#[schema(as = WantedStatus)]
pub enum Status {
    /// Not in the library.
    Missing,
    /// A download for it is in progress or not yet imported.
    Downloading,
    /// In the library at or above the cutoff (or at a quality Lithium can't tell).
    Available,
    /// In the library below the profile's cutoff.
    Upgradable,
}

impl Status {
    fn searchable(self) -> bool {
        matches!(self, Status::Missing | Status::Upgradable)
    }
}

/// A wanted entry with the profile that applies to it.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Wanted {
    pub id: i64,
    pub library_id: i64,
    pub kind: String,
    pub provider: String,
    pub provider_id: String,
    pub title: String,
    pub year: Option<i64>,
    pub external_ids: DbJson<BTreeMap<String, String>>,
    pub poster_url: Option<String>,
    pub quality_profile_id: Option<i64>,
    pub monitor: String,
    pub added_at: String,
    pub refreshed_at: Option<String>,
    pub cinema_date: Option<String>,
    pub digital_date: Option<String>,
    pub physical_date: Option<String>,
    /// Albums: the release date (MusicBrainz first release), for the calendar.
    pub release_date: Option<String>,
    /// Albums: the artist.
    pub artist: Option<String>,
    /// The entry's profile, else the library's, else the first one.
    pub profile_id: Option<i64>,
    /// Its library's indexers; none: every one.
    pub indexer_ids: Option<DbJson<Vec<i64>>>,
    /// Movies: the original and alternative titles (TMDB), for matching release names.
    pub alt_titles: DbJson<Vec<String>>,
}

impl Wanted {
    /// The indexers its searches may use; none: every one.
    pub fn only(&self) -> Option<&[i64]> {
        self.indexer_ids.as_ref().map(|ids| ids.0.as_slice())
    }
}

pub const WANTED_COLUMNS: &str = "w.id, w.library_id, w.kind, w.provider, w.provider_id, w.title, w.year,
    w.external_ids, w.poster_url, w.quality_profile_id, w.monitor, w.added_at, w.refreshed_at,
    w.cinema_date, w.digital_date, w.physical_date, w.release_date, w.artist,
    coalesce(w.quality_profile_id, l.quality_profile_id, (SELECT min(id) FROM quality_profiles)) AS profile_id, l.indexer_ids, w.alt_titles";
pub const WANTED_FROM: &str = "wanted w JOIN libraries l ON l.id = w.library_id";

pub async fn find(db: &SqlitePool, id: i64) -> Result<Option<Wanted>> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {WANTED_COLUMNS} FROM {WANTED_FROM} WHERE w.id = ?"
    )))
    .bind(id)
    .fetch_optional(db)
    .await?)
}

/// One movie, or one episode of a show.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct TargetStatus {
    pub season: Option<i64>,
    pub episode: Option<i64>,
    pub title: Option<String>,
    pub air_date: Option<String>,
    pub monitored: bool,
    pub status: Status,
    /// Quality of the file in the library.
    pub quality: Option<String>,
    /// The download bringing it, while `status` is `downloading` (filled by [`attach_downloads`]).
    pub download: Option<WantedDownload>,
}

/// Where a wanted target's download is, in plain stages.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = WantedStage)]
pub enum Stage {
    /// Waiting for a free slot, or for its first peers.
    Queued,
    Downloading,
    Paused,
    /// No peer for [`super::torrents::STALLED_MINUTES`] or more.
    Stalled,
    /// Finished; its files are being added to the library.
    Importing,
    /// Finished, but adding its files to the library failed (`import_error`).
    ImportFailed,
}

/// The download bringing a wanted target, as the Wanted pages show it.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct WantedDownload {
    pub id: i64,
    pub stage: Stage,
    /// 0 to 1.
    pub progress: f64,
    /// The library its files go to.
    pub library_name: Option<String>,
    /// Why adding it to the library failed; `POST /downloads/{id}/import` tries again.
    pub import_error: Option<String>,
}

fn stage(state: &str, finished: bool, stalled: bool, import_failed: bool) -> Stage {
    match state {
        _ if finished && import_failed => Stage::ImportFailed,
        _ if finished => Stage::Importing,
        "paused" => Stage::Paused,
        "queued" | "waiting" => Stage::Queued,
        _ if stalled => Stage::Stalled,
        _ => Stage::Downloading,
    }
}

/// Gives each `downloading` target the download bringing it (a failed import first), from the
/// engine's list: the downloads `targets` counts.
pub fn attach_downloads(
    targets: &mut [TargetStatus],
    wanted_id: i64,
    live: &[super::torrents::Download],
) {
    let linked: Vec<&super::torrents::Download> = live
        .iter()
        .filter(|d| {
            d.wanted_id == Some(wanted_id) && d.state != "failed" && d.imported_at.is_none()
        })
        .collect();
    for t in targets
        .iter_mut()
        .filter(|t| t.status == Status::Downloading)
    {
        t.download = linked
            .iter()
            .filter(|d| match (t.season, t.episode) {
                (Some(s), Some(e)) => covers(d.season, &d.episodes, s, e),
                _ => true,
            })
            .min_by_key(|d| d.import_error.is_none())
            .map(|d| WantedDownload {
                id: d.id,
                stage: stage(
                    &d.state,
                    d.completed_at.is_some() || matches!(d.state.as_str(), "seeding" | "completed"),
                    d.stalled_minutes.is_some(),
                    d.import_error.is_some(),
                ),
                progress: d.progress,
                library_name: d.library_name.clone(),
                import_error: d.import_error.clone(),
            });
    }
}

impl TargetStatus {
    fn aired(&self, today: &str) -> bool {
        self.air_date.as_deref().is_some_and(|d| d <= today)
    }

    /// Monitored, out (for episodes), wanted and not being downloaded.
    fn searchable(&self, kind: &str, today: &str) -> bool {
        self.monitored && (kind != "show" || self.aired(today)) && self.status.searchable()
    }
}

/// A linked download's season and episodes.
type DownloadTarget = (Option<i64>, Option<DbJson<Vec<i64>>>);
/// Season, episode, title, air date, monitored.
type EpisodeRow = (i64, i64, Option<String>, Option<String>, bool);

/// The status of every target of an entry: the movie or album, or each episode.
pub async fn targets(db: &SqlitePool, wanted: &Wanted) -> Result<Vec<TargetStatus>> {
    let cutoff: Option<String> = match wanted.profile_id {
        Some(id) => {
            sqlx::query_scalar("SELECT cutoff FROM quality_profiles WHERE id = ?")
                .bind(id)
                .fetch_optional(db)
                .await?
        }
        None => None,
    };
    let cutoff = cutoff.map_or(usize::MAX, |c| quality::rank(&c));
    let downloads: Vec<DownloadTarget> = sqlx::query_as(
        "SELECT season, episodes FROM downloads WHERE wanted_id = ? AND state != 'failed' AND imported_at IS NULL",
    )
    .bind(wanted.id)
    .fetch_all(db)
    .await?;
    let downloads: Vec<(Option<i64>, Vec<i64>)> = downloads
        .into_iter()
        .map(|(s, e)| (s, e.map(|e| e.0).unwrap_or_default()))
        .collect();

    if wanted.kind != "show" {
        let sql = if wanted.kind == "album" {
            "SELECT f.path FROM items a JOIN items t ON t.parent_id = a.id JOIN media_files f ON f.item_id = t.id
             WHERE a.kind = 'album' AND json_extract(a.external_ids, '$.musicbrainz') = ?"
        } else {
            "SELECT f.path FROM items i JOIN media_files f ON f.item_id = i.id
             WHERE i.kind = 'movie' AND json_extract(i.external_ids, '$.tmdb') = ?"
        };
        let paths: Vec<String> = sqlx::query_scalar(sql)
            .bind(&wanted.provider_id)
            .fetch_all(db)
            .await?;
        let quality = if wanted.kind == "album" {
            album_quality(&paths)
        } else {
            best_quality(&paths)
        };
        return Ok(vec![TargetStatus {
            season: None,
            episode: None,
            title: Some(wanted.title.clone()),
            air_date: None,
            monitored: wanted.monitor != "none",
            status: status(quality.as_deref(), cutoff, !downloads.is_empty()),
            quality,
            download: None,
        }]);
    }

    let files: Vec<(i64, i64, String)> = sqlx::query_as(
        "SELECT s.index_number, e.index_number, f.path
         FROM items sh
         JOIN items s ON s.parent_id = sh.id AND s.kind = 'season'
         JOIN items e ON e.parent_id = s.id AND e.kind = 'episode'
         JOIN media_files f ON f.item_id = e.id
         WHERE sh.kind = 'show' AND json_extract(sh.external_ids, '$.tvmaze') = ?
           AND s.index_number IS NOT NULL AND e.index_number IS NOT NULL",
    )
    .bind(&wanted.provider_id)
    .fetch_all(db)
    .await?;
    let mut by_episode: HashMap<(i64, i64), Vec<String>> = HashMap::new();
    for (season, episode, path) in files {
        by_episode.entry((season, episode)).or_default().push(path);
    }
    let episodes: Vec<EpisodeRow> = sqlx::query_as(
        "SELECT season, episode, title, air_date, monitored FROM wanted_episodes
         WHERE wanted_id = ? ORDER BY season, episode",
    )
    .bind(wanted.id)
    .fetch_all(db)
    .await?;
    Ok(episodes
        .into_iter()
        .map(|(season, episode, title, air_date, monitored)| {
            let quality = by_episode
                .get(&(season, episode))
                .and_then(|paths| best_quality(paths));
            let downloading = downloads
                .iter()
                .any(|(s, eps)| covers(*s, eps, season, episode));
            TargetStatus {
                season: Some(season),
                episode: Some(episode),
                title,
                air_date,
                monitored,
                status: status(quality.as_deref(), cutoff, downloading),
                quality,
                download: None,
            }
        })
        .collect())
}

/// The best quality among files, read from their names.
fn best_quality(paths: &[String]) -> Option<String> {
    paths
        .iter()
        .map(|p| {
            let name = Path::new(p)
                .file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_default();
            quality::of(&release::parse(&name))
        })
        .max_by_key(|q| quality::rank(q))
        .map(str::to_owned)
}

/// An album's quality from its tracks: lossless files are FLAC; lossy ones can't be told apart by name.
// shortcut: lossy tracks count as "unknown" (kept as is); reading their bitrate from the probe would allow upgrades.
fn album_quality(paths: &[String]) -> Option<String> {
    let lossless = |p: &String| {
        Path::new(p)
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| {
                matches!(
                    e.to_ascii_lowercase().as_str(),
                    "flac" | "alac" | "wav" | "aiff" | "aif" | "ape" | "wv"
                )
            })
    };
    match paths {
        [] => None,
        _ if paths.iter().all(lossless) => Some("flac".into()),
        _ => Some("unknown".into()),
    }
}

fn status(quality: Option<&str>, cutoff: usize, downloading: bool) -> Status {
    match quality {
        _ if downloading => Status::Downloading,
        None => Status::Missing,
        // shortcut: a file whose name tells no quality is kept as is; probing its resolution would allow upgrades.
        Some("unknown") => Status::Available,
        Some(q) if quality::rank(q) >= cutoff => Status::Available,
        Some(_) => Status::Upgradable,
    }
}

/// Whether a download for `season`/`episodes` (none: a pack) covers an episode.
fn covers(season: Option<i64>, episodes: &[i64], s: i64, e: i64) -> bool {
    season == Some(s) && (episodes.is_empty() || episodes.contains(&e))
}

/// Lowercase letters and digits only; "&" reads as "and".
pub fn normalize(title: &str) -> String {
    title
        .to_lowercase()
        .replace('&', "and")
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .collect()
}

/// Whether a release may name this entry: its title is at least close (the rest is its confidence).
fn names(info: &ReleaseInfo, wanted: &Wanted) -> bool {
    super::confidence::title(info, wanted).0 > 0
}

/// What a release would be grabbed for: `None` for a movie, `(season, [])` for a pack.
fn release_target(info: &ReleaseInfo, kind: &str) -> Option<Option<(i64, Vec<i64>)>> {
    match (kind, info.season) {
        ("movie" | "album", None) => Some(None),
        ("show", Some(season)) => Some(Some((season, info.episodes.clone()))),
        _ => None,
    }
}

/// The key of a wait for a better release: '' for a movie or album, 'S1' a pack, 'S1E2' episodes.
pub fn wait_key(target: &Option<(i64, Vec<i64>)>) -> String {
    match target {
        None => String::new(),
        Some((season, episodes)) => episodes
            .iter()
            .fold(format!("S{season}"), |key, e| format!("{key}E{e}")),
    }
}

/// Minutes left to wait for a better release for a target, `hours` after the first fitting one
/// appeared; `start` records that moment now if it isn't yet. None: no wait (any more).
pub async fn wait_left(
    db: &SqlitePool,
    wanted_id: i64,
    key: &str,
    hours: i64,
    start: bool,
) -> Result<Option<i64>> {
    if hours <= 0 {
        return Ok(None);
    }
    if start {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "INSERT OR IGNORE INTO release_waits (wanted_id, target, first_seen) VALUES (?, ?, {NOW})"
        )))
        .bind(wanted_id)
        .bind(key)
        .execute(db)
        .await?;
    }
    let left: Option<f64> = sqlx::query_scalar(
        "SELECT (julianday(first_seen) + ? / 24.0 - julianday('now')) * 1440 FROM release_waits
         WHERE wanted_id = ? AND target = ?",
    )
    .bind(hours)
    .bind(wanted_id)
    .bind(key)
    .fetch_optional(db)
    .await?;
    Ok(left.filter(|m| *m > 0.0).map(|m| m.ceil() as i64))
}

/// A show's known (season, episode) pairs.
pub async fn known_episodes(db: &SqlitePool, wanted_id: i64) -> Result<Vec<(i64, i64)>> {
    Ok(
        sqlx::query_as("SELECT season, episode FROM wanted_episodes WHERE wanted_id = ?")
            .bind(wanted_id)
            .fetch_all(db)
            .await?,
    )
}

/// Picks the best accepted release and starts its download. Returns its title. Below the cutoff,
/// it first waits the profile's hours for a better one, unless a person asked (`Origin::Direct`).
#[allow(clippy::too_many_arguments)]
async fn grab_best(
    state: &AppState,
    wanted: &Wanted,
    rules: &ProfileRules,
    existing: Option<&str>,
    releases: Vec<Release>,
    target: Option<(i64, Vec<i64>)>,
    episode_count: i64,
    origin: Origin,
) -> Result<Option<String>> {
    let existing = existing
        .filter(|q| *q != "unknown")
        .map(|quality| Existing {
            quality,
            proper: false,
        });
    let episodes = known_episodes(&state.db, wanted.id).await?;
    let mut judged: Vec<(i64, Release)> = Vec::new();
    for release in releases {
        if release.protocol != "torrent" || release.download.is_none() {
            continue;
        }
        // Skipped: a release replaced, or downloaded already; one removed by hand may come back.
        let tried: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM grab_history WHERE (info_hash = ? OR guid = ?) AND rejected)
                 OR EXISTS (SELECT 1 FROM downloads WHERE info_hash = ?)",
        )
        .bind(release.info_hash.as_deref().map(str::to_lowercase))
        .bind(&release.guid)
        .bind(release.info_hash.as_deref().map(str::to_lowercase))
        .fetch_one(&state.db)
        .await?;
        if tried {
            continue;
        }
        let confidence =
            super::confidence::confidence(&release.info, release.size, wanted, &episodes).score;
        let decision = decide::evaluate(
            &release,
            rules,
            &wanted.kind,
            episode_count,
            Some(confidence),
            existing,
        );
        if decision.accepted {
            judged.push((decision.score, release));
        }
    }
    judged.sort_by_key(|(score, _)| std::cmp::Reverse(*score));
    let key = wait_key(&target);
    if let Some((_, best)) = judged.first()
        && origin != Origin::Direct
        && quality::rank(quality::of(&best.info)) < quality::rank(&rules.cutoff)
        && wait_left(&state.db, wanted.id, &key, rules.delay_hours, true)
            .await?
            .is_some()
    {
        info!(
            wanted = wanted.title,
            release = best.title,
            "waiting for a better release"
        );
        return Ok(None);
    }
    for (_, release) in judged {
        let link = release.download.clone().expect("filtered");
        let (source, torrent) =
            match super::cardigann::grab_link(&state.db, Some(release.indexer_id), &link).await {
                Ok(resolved) => resolved,
                Err(e) => {
                    warn!(release = release.title, error = %e, "release not fetched");
                    continue;
                }
            };
        let new = NewDownload {
            source,
            torrent,
            release_title: Some(release.title.clone()),
            indexer_id: Some(release.indexer_id),
            size: release.size,
            guid: Some(release.guid.clone()),
            target: Some(Target {
                wanted_id: wanted.id,
                season: target.as_ref().map(|t| t.0),
                episodes: target.as_ref().map(|t| t.1.clone()).unwrap_or_default(),
                library_id: None,
            }),
            stream_for: None,
        };
        match state.torrents.add(new).await {
            Ok(_) => {
                info!(wanted = wanted.title, release = release.title, "grabbed");
                sqlx::query("DELETE FROM release_waits WHERE wanted_id = ? AND target = ?")
                    .bind(wanted.id)
                    .bind(&key)
                    .execute(&state.db)
                    .await?;
                state
                    .events
                    .publish("wanted.changed", serde_json::json!({ "id": wanted.id }));
                return Ok(Some(release.title));
            }
            Err(AddError::Duplicate | AddError::Invalid(_)) => continue,
            Err(AddError::Other(e)) => return Err(e),
        }
    }
    Ok(None)
}

async fn rules(state: &AppState, wanted: &Wanted) -> Result<Option<ProfileRules>> {
    let Some(id) = wanted.profile_id else {
        return Ok(None);
    };
    Ok(crate::api::quality_profiles::find(state, id)
        .await
        .ok()
        .map(|p| p.rules()))
}

async fn today(db: &SqlitePool) -> Result<String> {
    Ok(sqlx::query_scalar("SELECT date('now')")
        .fetch_one(db)
        .await?)
}

fn id(wanted: &Wanted, key: &str) -> Option<String> {
    wanted.external_ids.0.get(key).cloned()
}

/// The indexer search for a movie or an album.
pub fn search_query(wanted: &Wanted) -> SearchQuery {
    if wanted.kind == "album" {
        let artist = wanted.artist.clone().unwrap_or_default();
        return SearchQuery {
            q: Some(format!("{artist} {}", wanted.title).trim().to_owned()),
            kind: Some("album".into()),
            artist: Some(artist).filter(|a| !a.is_empty()),
            album: Some(wanted.title.clone()),
            ..Default::default()
        };
    }
    SearchQuery {
        q: Some(match wanted.year {
            Some(year) => format!("{} {year}", wanted.title),
            None => wanted.title.clone(),
        }),
        kind: Some("movie".into()),
        imdb: id(wanted, "imdb"),
        tmdb: Some(wanted.provider_id.clone()),
        ..Default::default()
    }
}

/// Searches the indexers `only` (none: all).
async fn search(
    state: &AppState,
    query: SearchQuery,
    origin: Origin,
    only: Option<&[i64]>,
) -> Result<Vec<Release>> {
    crate::api::indexers::search_all(state, &query, origin, only, false)
        .await
        .map_err(|e| anyhow::anyhow!("{e}"))
}

/// Searches the indexers for everything an entry is missing, and grabs what fits. Returns the grabbed titles.
/// `origin`: `Direct` for a person's Search now, `Automatic` for the server's own (resting indexers skipped).
pub async fn search_entry(
    state: &AppState,
    wanted: &Wanted,
    origin: Origin,
) -> Result<Vec<String>> {
    let Some(rules) = rules(state, wanted).await? else {
        return Ok(Vec::new());
    };
    let today = today(&state.db).await?;
    let mut grabbed = Vec::new();
    if wanted.kind != "show" {
        let target = targets(&state.db, wanted).await?.remove(0);
        if !target.searchable(&wanted.kind, &today) {
            return Ok(grabbed);
        }
        let releases = search(state, search_query(wanted), origin, wanted.only()).await?;
        let releases = releases
            .into_iter()
            .filter(|r| names(&r.info, wanted) && release_target(&r.info, &wanted.kind).is_some())
            .collect();
        grabbed.extend(
            grab_best(
                state,
                wanted,
                &rules,
                target.quality.as_deref(),
                releases,
                None,
                1,
                origin,
            )
            .await?,
        );
        return Ok(grabbed);
    }

    let searchable: Vec<TargetStatus> = targets(&state.db, wanted)
        .await?
        .into_iter()
        .filter(|t| t.searchable("show", &today))
        .collect();
    let mut seasons: BTreeMap<i64, Vec<&TargetStatus>> = BTreeMap::new();
    for t in &searchable {
        seasons.entry(t.season.unwrap_or(0)).or_default().push(t);
    }
    let query = |season: i64, episode: Option<i64>| SearchQuery {
        q: Some(wanted.title.clone()),
        kind: Some("show".into()),
        tvdb: id(wanted, "thetvdb"),
        season: Some(season),
        episode,
        ..Default::default()
    };
    for (season, episodes) in seasons {
        // A pack only replaces episodes that are all missing, so upgrades go episode by episode.
        let all_missing = season_all_missing(&state.db, wanted, season, &today).await?;
        if episodes.len() >= PACK_FROM && all_missing {
            let packs = search(state, query(season, None), origin, wanted.only())
                .await?
                .into_iter()
                .filter(|r| {
                    names(&r.info, wanted)
                        && r.info.season == Some(season)
                        && r.info.episodes.is_empty()
                })
                .collect();
            let count = episodes.len() as i64;
            if let Some(title) = grab_best(
                state,
                wanted,
                &rules,
                None,
                packs,
                Some((season, Vec::new())),
                count,
                origin,
            )
            .await?
            {
                grabbed.push(title);
                continue;
            }
        }
        for t in episodes {
            let episode = t.episode.unwrap_or(0);
            let releases = search(state, query(season, Some(episode)), origin, wanted.only())
                .await?
                .into_iter()
                .filter(|r| {
                    names(&r.info, wanted)
                        && r.info.season == Some(season)
                        && r.info.episodes.contains(&episode)
                })
                .collect();
            let target = Some((season, vec![episode]));
            grabbed.extend(
                grab_best(
                    state,
                    wanted,
                    &rules,
                    t.quality.as_deref(),
                    releases,
                    target,
                    1,
                    origin,
                )
                .await?,
            );
        }
    }
    Ok(grabbed)
}

/// Every aired, monitored episode of the season is missing (and there is at least one).
async fn season_all_missing(
    db: &SqlitePool,
    wanted: &Wanted,
    season: i64,
    today: &str,
) -> Result<bool> {
    let wanted_here: Vec<TargetStatus> = targets(db, wanted)
        .await?
        .into_iter()
        .filter(|t| t.season == Some(season) && t.monitored && t.aired(today))
        .collect();
    Ok(!wanted_here.is_empty() && wanted_here.iter().all(|t| t.status == Status::Missing))
}

/// Checks the indexers' recent releases against every monitored entry.
pub async fn rss(state: &AppState) -> Result<usize> {
    refresh_stale(state).await;
    let releases = search(state, SearchQuery::default(), Origin::Automatic, None).await?;
    if releases.is_empty() {
        return Ok(0);
    }
    let media = crate::api::indexers::media_types(&state.db).await?;
    let entries: Vec<Wanted> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {WANTED_COLUMNS} FROM {WANTED_FROM} WHERE w.monitor != 'none'"
    )))
    .fetch_all(&state.db)
    .await?;
    let today = today(&state.db).await?;
    let mut grabbed = 0;
    for wanted in entries {
        let Some(rules) = rules(state, &wanted).await? else {
            continue;
        };
        // Releases naming this entry, grouped by what they would be grabbed for.
        let mut groups: BTreeMap<Option<(i64, Vec<i64>)>, Vec<Release>> = BTreeMap::new();
        // Only from its library's indexers, used for its type.
        let from = releases.iter().filter(|r| {
            crate::api::indexers::takes(&media, wanted.only(), r.indexer_id, &wanted.kind)
        });
        for release in from {
            if names(&release.info, &wanted)
                && let Some(target) = release_target(&release.info, &wanted.kind)
            {
                groups.entry(target).or_default().push(release.clone());
            }
        }
        for (target, group) in groups {
            let statuses = targets(&state.db, &wanted).await?;
            let (eligible, existing, count) = match &target {
                None => {
                    let single = &statuses[0];
                    (
                        single.searchable(&wanted.kind, &today),
                        single.quality.clone(),
                        1,
                    )
                }
                Some((season, episodes)) if episodes.is_empty() => (
                    season_all_missing(&state.db, &wanted, *season, &today).await?,
                    None,
                    statuses
                        .iter()
                        .filter(|t| t.season == Some(*season))
                        .count() as i64,
                ),
                Some((season, episodes)) => {
                    let covered: Vec<&TargetStatus> = statuses
                        .iter()
                        .filter(|t| {
                            t.season == Some(*season)
                                && t.episode.is_some_and(|e| episodes.contains(&e))
                        })
                        .collect();
                    (
                        covered.len() == episodes.len()
                            && covered.iter().all(|t| t.searchable("show", &today)),
                        covered
                            .iter()
                            .filter_map(|t| t.quality.clone())
                            .min_by_key(|q| quality::rank(q)),
                        episodes.len() as i64,
                    )
                }
            };
            if eligible
                && grab_best(
                    state,
                    &wanted,
                    &rules,
                    existing.as_deref(),
                    group,
                    target,
                    count,
                    Origin::Automatic,
                )
                .await?
                .is_some()
            {
                grabbed += 1;
            }
        }
    }
    // The same feed adds the titles it names to streaming libraries.
    match super::catalog::from_releases(state, &releases).await {
        Ok(added) if added > 0 => info!(added, "titles added to streaming libraries from RSS"),
        Ok(_) => {}
        Err(e) => warn!(
            error = format!("{e:#}"),
            "streaming libraries: RSS titles not added"
        ),
    }
    Ok(grabbed)
}

/// Fetches shows' episodes, movies' release dates and the dates of albums not out yet again once a day.
async fn refresh_stale(state: &AppState) {
    let stale: Vec<(i64, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT id, kind FROM wanted
         WHERE (kind != 'album' OR release_date IS NULL OR release_date >= date('now'))
           AND (refreshed_at IS NULL OR julianday({NOW}) - julianday(refreshed_at)  > {EPISODES_STALE_HOURS} / 24.0)"
    )))
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    for (id, kind) in stale {
        let refreshed = match kind.as_str() {
            "show" => refresh_episodes(state, id).await,
            "album" => refresh_album(state, id).await,
            _ => refresh_movie(state, id).await,
        };
        if let Err(e) = refreshed {
            warn!(
                wanted = id,
                error = format!("{e:#}"),
                "wanted entry not refreshed"
            );
        }
    }
    // Entries finished meanwhile (a show just ended, a cutoff lowered) leave.
    let ids: Vec<i64> = sqlx::query_scalar("SELECT id FROM wanted")
        .fetch_all(&state.db)
        .await
        .unwrap_or_default();
    for id in ids {
        if let Err(e) = finish_if_done(state, id).await {
            warn!(
                wanted = id,
                error = format!("{e:#}"),
                "wanted entry not checked"
            );
        }
    }
}

/// Removes entry `id` from the wanted list once nothing is left to get: a movie or album in the
/// library at or above its cutoff; a show that has ended with every monitored episode in. Its
/// files and downloads stay, as when it's removed by hand. Returns whether it left.
pub async fn finish_if_done(state: &AppState, id: i64) -> Result<bool> {
    let Some(wanted) = find(&state.db, id).await? else {
        return Ok(false);
    };
    let statuses = targets(&state.db, &wanted).await?;
    let available = |t: &TargetStatus| t.status == Status::Available;
    let done = if wanted.kind == "show" {
        let ended: bool = sqlx::query_scalar("SELECT ended FROM wanted WHERE id = ?")
            .bind(id)
            .fetch_one(&state.db)
            .await?;
        let mut monitored = statuses.iter().filter(|t| t.monitored).peekable();
        // A show monitoring nothing never leaves on its own: its owner chose to keep it.
        ended && monitored.peek().is_some() && monitored.all(available)
    } else {
        !statuses.is_empty() && statuses.iter().all(available)
    };
    if !done {
        return Ok(false);
    }
    sqlx::query("DELETE FROM wanted WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    info!(
        wanted = id,
        title = wanted.title,
        "wanted entry done: left the list"
    );
    state
        .events
        .publish("wanted.changed", serde_json::json!({ "id": id }));
    Ok(true)
}

/// Fetches an album's release date again (MusicBrainz first release; it can be announced or moved).
pub async fn refresh_album(state: &AppState, wanted_id: i64) -> Result<()> {
    let Some(wanted) = find(&state.db, wanted_id).await? else {
        return Ok(());
    };
    let album =
        crate::metadata::musicbrainz::album(&state.metadata.http, &wanted.provider_id).await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE wanted SET release_date = coalesce(?, release_date), refreshed_at = {NOW} WHERE id = ?"
    )))
    .bind(album.and_then(|a| a.air_date))
    .bind(wanted_id)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// Fetches a movie's title, poster and release dates again (needs the TMDB key).
pub async fn refresh_movie(state: &AppState, wanted_id: i64) -> Result<()> {
    let Some(wanted) = find(&state.db, wanted_id).await? else {
        return Ok(());
    };
    let settings = crate::metadata::provider_settings(&state.db).await?;
    let Some(key) = settings.tmdb_key else {
        return Ok(());
    };
    let http = &state.metadata.http;
    let movie =
        crate::metadata::tmdb::movie(http, &key, &settings.language, &wanted.provider_id).await?;
    // Release names may use the original title or another country's.
    let mut alt_titles: Vec<String> = movie
        .iter()
        .filter_map(|m| m.original_title.clone())
        .collect();
    match crate::metadata::tmdb::alternative_titles(http, &key, &wanted.provider_id).await {
        Ok(titles) => alt_titles.extend(titles),
        Err(e) => warn!(error = format!("{e:#}"), "alternative titles not fetched"),
    }
    alt_titles.sort();
    alt_titles.dedup();
    let region = crate::metadata::tmdb::region(&settings.language);
    let dates =
        crate::metadata::tmdb::release_dates(http, &key, &wanted.provider_id, &region).await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE wanted SET title = coalesce(?, title), poster_url = coalesce(?, poster_url),
            cinema_date = ?, digital_date = ?, physical_date = ?, alt_titles = ?, refreshed_at = {NOW} WHERE id = ?"
    )))
    .bind(movie.as_ref().map(|m| &m.title))
    .bind(movie.as_ref().and_then(|m| m.poster_url.as_ref()))
    .bind(dates.cinema)
    .bind(dates.digital)
    .bind(dates.physical)
    .bind(DbJson(&alt_titles))
    .bind(wanted_id)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// Fetches a show's episode list again. New episodes are monitored unless the show monitors nothing,
/// or only the episodes checked.
pub async fn refresh_episodes(state: &AppState, wanted_id: i64) -> Result<()> {
    let Some(wanted) = find(&state.db, wanted_id).await? else {
        return Ok(());
    };
    let Some(show) = tvmaze::show(&state.metadata.http, &wanted.provider_id).await? else {
        return Ok(());
    };
    let mut tx = crate::db::begin_write(&state.db).await?;
    let monitor_new = !matches!(wanted.monitor.as_str(), "none" | "some");
    save_episodes(&mut tx, wanted_id, &show, monitor_new).await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE wanted SET title = ?, year = ?, poster_url = coalesce(?, poster_url), refreshed_at = {NOW} WHERE id = ?"
    )))
    .bind(&show.show.title)
    .bind(show.show.year)
    .bind(&show.show.poster_url)
    .bind(wanted_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

/// Adds episodes not known yet (monitored as `monitor_new` says), updates the others' titles and
/// dates, and records whether the show has ended.
pub async fn save_episodes(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    wanted_id: i64,
    show: &tvmaze::ShowMatch,
    monitor_new: bool,
) -> Result<()> {
    sqlx::query("UPDATE wanted SET ended = ? WHERE id = ?")
        .bind(show.ended)
        .bind(wanted_id)
        .execute(&mut **tx)
        .await?;
    for ((season, episode), e) in &show.episodes {
        sqlx::query(
            "INSERT INTO wanted_episodes (wanted_id, season, episode, title, air_date, monitored)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (wanted_id, season, episode) DO UPDATE SET title = excluded.title, air_date = excluded.air_date",
        )
        .bind(wanted_id)
        .bind(season)
        .bind(episode)
        .bind(&e.title)
        .bind(&e.air_date)
        .bind(monitor_new && *season > 0)
        .execute(&mut **tx)
        .await?;
    }
    Ok(())
}

/// Work for the monitor task.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Job {
    /// Search one entry now.
    Entry(i64),
    /// Search every monitored entry.
    AllMissing,
    Rss,
    /// Import a finished download into its library.
    Import(i64),
    /// Delete a download's copy in the downloads folder, once done sharing and in a library.
    RemoveCopy(i64),
    /// Add the new albums of monitored artists not checked for a day.
    Artists,
}

#[derive(Default)]
struct Queue {
    jobs: VecDeque<Job>,
    running: bool,
}

/// Runs searches one at a time, so two never grab for the same target.
#[derive(Default)]
pub struct Monitor {
    queue: Mutex<Queue>,
}

impl Monitor {
    pub fn request(&self, state: &AppState, job: Job) {
        let mut queue = self.queue.lock().expect("monitor queue");
        if !queue.jobs.contains(&job) {
            queue.jobs.push_back(job);
        }
        if !queue.running {
            queue.running = true;
            let state = state.clone();
            tokio::spawn(async move { state.monitor.work(&state).await });
        }
    }

    async fn work(&self, state: &AppState) {
        loop {
            let job = {
                let mut queue = self.queue.lock().expect("monitor queue");
                match queue.jobs.pop_front() {
                    Some(job) => job,
                    None => {
                        queue.running = false;
                        return;
                    }
                }
            };
            if let Err(e) = run(state, job).await {
                warn!(?job, error = format!("{e:#}"), "monitor job failed");
            }
        }
    }

    /// Waits until queued work is done (tests).
    pub async fn wait_idle(&self) {
        while self.queue.lock().expect("monitor queue").running {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }
}

async fn run(state: &AppState, job: Job) -> Result<()> {
    match job {
        Job::Entry(id) => {
            if let Some(wanted) = find(&state.db, id).await? {
                search_entry(state, &wanted, Origin::Automatic).await?;
            }
        }
        Job::AllMissing => {
            let ids: Vec<i64> =
                sqlx::query_scalar("SELECT id FROM wanted WHERE monitor != 'none' ORDER BY id")
                    .fetch_all(&state.db)
                    .await?;
            for id in ids {
                if let Some(wanted) = find(&state.db, id).await? {
                    search_entry(state, &wanted, Origin::Automatic).await?;
                }
            }
        }
        Job::Import(id) => {
            super::import::import(state, id).await?;
            // Sharing may have ended before it was in the library.
            super::import::remove_download_copy(state, id).await?;
        }
        Job::RemoveCopy(id) => {
            super::import::remove_download_copy(state, id).await?;
        }
        Job::Artists => {
            let added = super::artists::check(state).await?;
            if added > 0 {
                info!(added, "albums of monitored artists wanted");
            }
        }
        Job::Rss => {
            // Imports missed while the server was down, or whose event was dropped.
            for id in super::import::pending(&state.db).await? {
                super::import::import(state, id).await?;
            }
            // Copies whose event was missed (a restart, a failed check).
            for id in super::import::shared(&state.db).await? {
                super::import::remove_download_copy(state, id).await?;
            }
            // Files of downloads removed earlier that are in a library.
            let cleaned = super::import::clean_leftovers(state).await?;
            if cleaned > 0 {
                info!(cleaned, "leftover files deleted from the downloads folder");
            }
            crate::library::upload::clean(state).await?;
            let grabbed = rss(state).await?;
            if grabbed > 0 {
                info!(grabbed, "RSS grabs");
            }
        }
    }
    Ok(())
}

/// Imports downloads as they finish, and checks recent releases as often as the download settings
/// say: first right away, which also imports what finished while the server was down.
pub fn spawn(state: AppState) {
    let mut events = state.events.subscribe();
    let listener = state.clone();
    tokio::spawn(async move {
        loop {
            match events.recv().await {
                Ok(message) => {
                    let Ok(event) = serde_json::from_str::<serde_json::Value>(&message) else {
                        continue;
                    };
                    let id = event["data"]["id"].as_i64();
                    if event["type"] == "download.completed"
                        && let Some(id) = id
                    {
                        listener.monitor.request(&listener, Job::Import(id));
                    }
                    if event["type"] == "download.shared"
                        && let Some(id) = id
                    {
                        listener.monitor.request(&listener, Job::RemoveCopy(id));
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(tokio::sync::broadcast::error::RecvError::Closed) => return,
            }
        }
    });
    tokio::spawn(async move {
        // Looks every minute, so a changed interval applies without waiting out the old one.
        let mut last: Option<tokio::time::Instant> = None;
        // The e2e servers make a minute shorter, to see the checks come as often as set.
        let length = std::env::var("LITHIUM_MONITOR_MINUTE_SECONDS")
            .ok()
            .and_then(|s| s.parse().ok())
            .filter(|&s: &u64| s > 0)
            .unwrap_or(60);
        let mut minute = tokio::time::interval(Duration::from_secs(length));
        loop {
            minute.tick().await;
            let minutes = super::torrents::rss_minutes(&state.db).await.unwrap_or(15);
            if last.is_some_and(|t| t.elapsed() < Duration::from_secs(minutes as u64 * length)) {
                continue;
            }
            last = Some(tokio::time::Instant::now());
            state.monitor.request(&state, Job::Rss);
            state.monitor.request(&state, Job::Artists);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wanted(kind: &str, title: &str, year: Option<i64>) -> Wanted {
        Wanted {
            id: 1,
            library_id: 1,
            kind: kind.into(),
            provider: String::new(),
            provider_id: String::new(),
            title: title.into(),
            year,
            external_ids: DbJson(BTreeMap::new()),
            poster_url: None,
            quality_profile_id: None,
            monitor: "all".into(),
            added_at: String::new(),
            refreshed_at: None,
            cinema_date: None,
            digital_date: None,
            physical_date: None,
            release_date: None,
            artist: None,
            profile_id: None,
            indexer_ids: None,
            alt_titles: DbJson(Vec::new()),
        }
    }

    #[test]
    fn release_names_match_titles() {
        let movie = wanted("movie", "Spider-Man: Into the Spider-Verse", Some(2018));
        assert!(names(
            &release::parse("Spider-Man.Into.the.Spider-Verse.2018.1080p.BluRay.x264-GRP"),
            &movie
        ));
        assert!(names(
            &release::parse("Spider-Man.Into.the.Spider-Verse.2019.1080p.WEB-DL"),
            &movie
        ));
        assert!(!names(
            &release::parse("Spider-Man.2002.1080p.BluRay"),
            &movie
        ));

        let show = wanted("show", "Law & Order", Some(1990));
        assert!(names(
            &release::parse("Law.and.Order.S01E02.720p.HDTV"),
            &show
        ));
        assert!(names(
            &release::parse("Law.&.Order.S01E02.720p.HDTV"),
            &show
        ));
        assert!(!names(
            &release::parse("Law.and.Order.SVU.S01E02.720p.HDTV"),
            &show
        ));

        let album = Wanted {
            artist: Some("Sia".into()),
            ..wanted("album", "1000 Forms of Fear", Some(2014))
        };
        for (name, ok) in [
            ("Sia - 1000 Forms of Fear (2014) [FLAC 24bit]", true),
            ("Sia-1000_Forms_Of_Fear-(Deluxe_Edition)-WEB-2014-GRP", true),
            ("Sia - 1000 Forms of Fear [MP3 320]", true),
            ("Other Artist - 1000 Forms of Fear [FLAC]", false),
            ("Sia - This Is Acting (2016) [FLAC]", false),
        ] {
            assert_eq!(names(&release::parse(name), &album), ok, "{name}");
        }
        assert_eq!(album_quality(&[]), None);
        assert_eq!(
            album_quality(&["/a/01.flac".into()]).as_deref(),
            Some("flac")
        );
        assert_eq!(
            album_quality(&["/a/01.flac".into(), "/a/02.mp3".into()]).as_deref(),
            Some("unknown")
        );
    }

    #[test]
    fn release_targets() {
        let info = release::parse("Show.S02.1080p.WEB-DL");
        assert_eq!(release_target(&info, "show"), Some(Some((2, vec![]))));
        let info = release::parse("Show.S02E03E04.1080p.WEB-DL");
        assert_eq!(release_target(&info, "show"), Some(Some((2, vec![3, 4]))));
        assert_eq!(release_target(&info, "movie"), None);
        assert_eq!(
            release_target(&release::parse("Movie.2010.1080p"), "show"),
            None
        );
    }

    #[test]
    fn statuses() {
        let cutoff = quality::rank("bluray-1080p");
        assert_eq!(status(None, cutoff, false), Status::Missing);
        assert_eq!(status(None, cutoff, true), Status::Downloading);
        assert_eq!(
            status(Some("webdl-720p"), cutoff, false),
            Status::Upgradable
        );
        assert_eq!(
            status(Some("bluray-1080p"), cutoff, false),
            Status::Available
        );
        assert_eq!(status(Some("unknown"), cutoff, false), Status::Available);
    }

    #[test]
    fn download_stages() {
        assert_eq!(
            stage("downloading", false, false, false),
            Stage::Downloading
        );
        assert_eq!(stage("downloading", false, true, false), Stage::Stalled);
        assert_eq!(stage("paused", false, true, false), Stage::Paused);
        assert_eq!(stage("waiting", false, false, false), Stage::Queued);
        assert_eq!(stage("queued", false, false, false), Stage::Queued);
        // Finished: seeding or done, the import is what's left.
        assert_eq!(stage("seeding", true, false, false), Stage::Importing);
        assert_eq!(stage("paused", true, false, false), Stage::Importing);
        assert_eq!(stage("completed", true, false, true), Stage::ImportFailed);
    }

    #[test]
    fn downloads_cover_episodes() {
        assert!(covers(Some(1), &[], 1, 5));
        assert!(covers(Some(1), &[5, 6], 1, 6));
        assert!(!covers(Some(1), &[5], 1, 6));
        assert!(!covers(Some(2), &[], 1, 1));
        assert!(!covers(None, &[], 1, 1));
    }

    #[test]
    fn normalizes_titles() {
        assert_eq!(normalize("The Office (US)"), "theofficeus");
        assert_eq!(normalize("Law & Order"), "lawandorder");
    }
}
