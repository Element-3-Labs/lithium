//! Calendars (admins): what's coming for wanted titles, and upcoming releases to discover.

use std::collections::HashMap;

use axum::Json;
use axum::extract::State;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::acquire::monitor::{self, Status, TargetStatus, WANTED_COLUMNS, WANTED_FROM, Wanted};
use crate::auth::Admin;
use crate::error::{ApiError, ApiQuery};

/// The longest range of my calendar, in days.
const MINE_MAX_DAYS: i64 = 62;

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct Range {
    /// First day, `YYYY-MM-DD`.
    pub from: String,
    /// Last day, included.
    pub to: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum CalendarStatus {
    /// Not out yet.
    Upcoming,
    Available,
    Downloading,
    Missing,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct CalendarEntry {
    pub date: String,
    /// `episode`, `movie` or `album`.
    pub kind: String,
    /// `air` for episodes; `cinema`, `digital` or `physical` for movies; `album` for albums.
    pub release: String,
    pub wanted_id: i64,
    pub title: String,
    pub season: Option<i64>,
    pub episode: Option<i64>,
    pub episode_title: Option<String>,
    pub poster_url: Option<String>,
    /// Albums: the artist.
    pub artist: Option<String>,
    pub status: CalendarStatus,
}

/// Checks a range and returns its length in days.
pub(crate) async fn days(state: &AppState, range: &Range, max: i64) -> Result<i64, ApiError> {
    let valid = |d: &str| d.len() == 10 && d.chars().all(|c| c.is_ascii_digit() || c == '-');
    if !valid(&range.from) || !valid(&range.to) {
        return Err(ApiError::BadRequest("dates are YYYY-MM-DD".into()));
    }
    let span: Option<f64> = sqlx::query_scalar("SELECT julianday(?2) - julianday(?1)")
        .bind(&range.from)
        .bind(&range.to)
        .fetch_one(&state.db)
        .await?;
    match span {
        Some(span) if (0.0..max as f64).contains(&span) => Ok(span as i64 + 1),
        Some(_) => Err(ApiError::BadRequest(format!(
            "the range must run forward, over at most {max} days"
        ))),
        None => Err(ApiError::BadRequest("dates are YYYY-MM-DD".into())),
    }
}

fn status(target: Option<&TargetStatus>, date: &str, today: &str) -> CalendarStatus {
    if date > today {
        return CalendarStatus::Upcoming;
    }
    match target.map(|t| t.status) {
        Some(Status::Available | Status::Upgradable) => CalendarStatus::Available,
        Some(Status::Downloading) => CalendarStatus::Downloading,
        _ => CalendarStatus::Missing,
    }
}

/// Wanted episodes' air dates, wanted movies' releases and wanted albums' release dates between
/// two days, with their status.
#[utoipa::path(operation_id = "my_calendar", get, path = "/calendar", tag = "monitoring", params(Range),
    responses((status = 200, body = Vec<CalendarEntry>), (status = 400, body = crate::error::Problem), (status = 403, body = crate::error::Problem)))]
pub async fn mine(
    State(state): State<AppState>,
    _: Admin,
    ApiQuery(range): ApiQuery<Range>,
) -> Result<Json<Vec<CalendarEntry>>, ApiError> {
    days(&state, &range, MINE_MAX_DAYS).await?;
    let today: String = sqlx::query_scalar("SELECT date('now')")
        .fetch_one(&state.db)
        .await?;
    let entries: Vec<Wanted> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {WANTED_COLUMNS} FROM {WANTED_FROM}
         WHERE EXISTS (SELECT 1 FROM wanted_episodes e WHERE e.wanted_id = w.id AND e.monitored AND e.air_date BETWEEN ?1 AND ?2)
            OR w.cinema_date BETWEEN ?1 AND ?2 OR w.digital_date BETWEEN ?1 AND ?2 OR w.physical_date BETWEEN ?1 AND ?2
            OR (w.kind = 'album' AND w.release_date BETWEEN ?1 AND ?2)"
    )))
    .bind(&range.from)
    .bind(&range.to)
    .fetch_all(&state.db)
    .await?;
    let mut out = Vec::new();
    for wanted in entries {
        let targets = monitor::targets(&state.db, &wanted).await?;
        let entry = |date: &str, release: &str, target: Option<&TargetStatus>| CalendarEntry {
            date: date.to_owned(),
            kind: match wanted.kind.as_str() {
                "show" => "episode",
                other => other,
            }
            .into(),
            release: release.into(),
            wanted_id: wanted.id,
            title: wanted.title.clone(),
            season: target.and_then(|t| t.season),
            episode: target.and_then(|t| t.episode),
            episode_title: target
                .filter(|_| wanted.kind == "show")
                .and_then(|t| t.title.clone()),
            poster_url: wanted.poster_url.clone(),
            artist: wanted.artist.clone(),
            status: status(target, date, &today),
        };
        if wanted.kind == "album" {
            if let Some(date) = wanted.release_date.as_deref() {
                out.push(entry(date, "album", targets.first()));
            }
        } else if wanted.kind == "movie" {
            let dates = [
                ("cinema", &wanted.cinema_date),
                ("digital", &wanted.digital_date),
                ("physical", &wanted.physical_date),
            ];
            for (release, date) in dates {
                if let Some(date) = date
                    .as_deref()
                    .filter(|d| (range.from.as_str()..=range.to.as_str()).contains(d))
                {
                    out.push(entry(date, release, targets.first()));
                }
            }
        } else {
            let by_episode: HashMap<(i64, i64), &TargetStatus> = targets
                .iter()
                .filter_map(|t| Some(((t.season?, t.episode?), t)))
                .collect();
            for target in by_episode.values() {
                if let Some(date) = target.air_date.as_deref().filter(|d| {
                    target.monitored && (range.from.as_str()..=range.to.as_str()).contains(d)
                }) {
                    out.push(entry(date, "air", Some(target)));
                }
            }
        }
    }
    out.sort_by(|a, b| {
        (&a.date, &a.title, a.season, a.episode).cmp(&(&b.date, &b.title, b.season, b.episode))
    });
    Ok(Json(out))
}

/// The longest range of the discover calendar, in days.
const DISCOVER_MAX_DAYS: i64 = 14;
/// Shows listed per day at most.
const SHOWS_PER_DAY: usize = 60;
const CACHE_LIFETIME: std::time::Duration = std::time::Duration::from_secs(3600);

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct DiscoverQuery {
    /// `movie` (TMDB, needs the key), `show` (TVmaze) or `album` (ListenBrainz: albums and EPs).
    pub kind: String,
    pub from: String,
    pub to: String,
    /// Only this genre, e.g. `Drama`.
    pub genre: Option<String>,
    /// Shows: only this network or streaming service.
    pub network: Option<String>,
}

/// A release coming out.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct Upcoming {
    pub date: String,
    /// `movie`, `show` or `album`.
    pub kind: String,
    /// TMDB id (movies), TVmaze id (shows) or MusicBrainz release group (albums), to add it to the wanted list.
    pub provider_id: String,
    pub title: String,
    /// Shows: "S02E01 · Title", "+ 2 more"; albums: the artist.
    pub subtitle: Option<String>,
    pub overview: Option<String>,
    pub poster_url: Option<String>,
    pub genres: Vec<String>,
    pub network: Option<String>,
    /// A season's first episode.
    pub premiere: bool,
    /// Set when it's already wanted.
    pub wanted_id: Option<i64>,
}

type Cache = std::sync::Mutex<HashMap<String, (std::time::Instant, Vec<Upcoming>)>>;
static CACHE: std::sync::LazyLock<Cache> = std::sync::LazyLock::new(Cache::default);

fn cached(key: &str) -> Option<Vec<Upcoming>> {
    let cache = CACHE.lock().expect("calendar cache");
    cache
        .get(key)
        .filter(|(at, _)| at.elapsed() < CACHE_LIFETIME)
        .map(|(_, v)| v.clone())
}

/// Entries the cache holds at most: past it, the oldest go.
const CACHE_CAP: usize = 256;

fn remember(key: String, value: &[Upcoming]) {
    let mut cache = CACHE.lock().expect("calendar cache");
    cache.retain(|_, (at, _)| at.elapsed() < CACHE_LIFETIME);
    cache.insert(key, (std::time::Instant::now(), value.to_vec()));
    if cache.len() > CACHE_CAP {
        let mut ages: Vec<(std::time::Instant, String)> =
            cache.iter().map(|(k, (at, _))| (*at, k.clone())).collect();
        ages.sort();
        for (_, key) in ages.into_iter().take(cache.len() - CACHE_CAP) {
            cache.remove(&key);
        }
    }
}

/// Episodes of a day, one entry per show: premieres first, then the most popular.
fn shows_of_day(airings: Vec<crate::metadata::tvmaze::Airing>) -> Vec<Upcoming> {
    let mut by_show: Vec<(i64, Vec<crate::metadata::tvmaze::Airing>)> = Vec::new();
    for a in airings {
        match by_show.iter_mut().find(|(_, v)| v[0].show_id == a.show_id) {
            Some((_, v)) => v.push(a),
            None => by_show.push((a.weight, vec![a])),
        }
    }
    by_show.sort_by_key(|(weight, _)| std::cmp::Reverse(*weight));
    let mut out: Vec<Upcoming> = by_show
        .into_iter()
        .map(|(_, mut episodes)| {
            episodes.sort_by_key(|e| (e.season, e.episode));
            let first = &episodes[0];
            let code = |e: &crate::metadata::tvmaze::Airing| match e.episode {
                Some(n) => format!("S{:02}E{n:02}", e.season),
                None => "Special".into(),
            };
            let mut subtitle = code(first);
            if let Some(title) = &first.episode_title {
                subtitle.push_str(&format!(" · {title}"));
            }
            if episodes.len() > 1 {
                subtitle.push_str(&format!(" + {} more", episodes.len() - 1));
            }
            Upcoming {
                date: first.date.clone(),
                kind: "show".into(),
                provider_id: first.show_id.clone(),
                title: first.show.clone(),
                subtitle: Some(subtitle),
                overview: first.overview.clone(),
                poster_url: first.poster_url.clone(),
                genres: first.genres.clone(),
                network: first.network.clone(),
                premiere: first.episode == Some(1),
                wanted_id: None,
            }
        })
        .collect();
    // Stable: premieres first, each group still by popularity.
    out.sort_by_key(|u| std::cmp::Reverse(u.premiere));
    out.truncate(SHOWS_PER_DAY);
    out
}

/// Upcoming movies (TMDB), episodes airing (TVmaze) or albums (ListenBrainz) to discover, with filters.
#[utoipa::path(operation_id = "discover_calendar", get, path = "/calendar/discover", tag = "monitoring", params(DiscoverQuery),
    responses(
        (status = 200, body = Vec<Upcoming>),
        (status = 400, description = "Bad range, kind, or no TMDB key for movies", body = crate::error::Problem),
        (status = 502, body = crate::error::Problem),
    ))]
pub async fn discover(
    State(state): State<AppState>,
    _: Admin,
    ApiQuery(query): ApiQuery<DiscoverQuery>,
) -> Result<Json<Vec<Upcoming>>, ApiError> {
    let range = Range {
        from: query.from.clone(),
        to: query.to.clone(),
    };
    let days = days(&state, &range, DISCOVER_MAX_DAYS).await?;
    let settings = crate::metadata::provider_settings(&state.db).await?;
    let region = crate::metadata::tmdb::region(&settings.language);
    let http = &state.metadata.http;
    let unreachable = |e: anyhow::Error| {
        ApiError::Rejected(
            axum::http::StatusCode::BAD_GATEWAY,
            format!("the provider can't be reached: {e:#}"),
        )
    };
    let mut found = match query.kind.as_str() {
        "movie" => {
            let key = settings.tmdb_key.ok_or_else(|| {
                ApiError::BadRequest(
                    "movies need a TMDB key: add one in Settings → Posters and info".into(),
                )
            })?;
            let cache_key = format!("movie {region} {} {}", range.from, range.to);
            match cached(&cache_key) {
                Some(hit) => hit,
                None => {
                    let movies = crate::metadata::tmdb::discover_movies(
                        http,
                        &key,
                        &settings.language,
                        &region,
                        &range.from,
                        &range.to,
                    )
                    .await
                    .map_err(unreachable)?;
                    let movies: Vec<Upcoming> = movies
                        .into_iter()
                        .map(|m| Upcoming {
                            date: m.date,
                            kind: "movie".into(),
                            provider_id: m.provider_id,
                            title: m.title,
                            subtitle: None,
                            overview: m.overview,
                            poster_url: m.poster_url,
                            genres: m.genres,
                            network: None,
                            premiere: false,
                            wanted_id: None,
                        })
                        .collect();
                    remember(cache_key, &movies);
                    movies
                }
            }
        }
        "show" => {
            let dates: Vec<String> = sqlx::query_scalar(
                "WITH RECURSIVE d(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM d WHERE n + 1 < ?2)
                 SELECT date(?1, '+' || n || ' days') FROM d",
            )
            .bind(&range.from)
            .bind(days)
            .fetch_all(&state.db)
            .await?;
            let mut all = Vec::new();
            for date in dates {
                let cache_key = format!("show {region} {date}");
                let day = match cached(&cache_key) {
                    Some(hit) => hit,
                    None => {
                        let airings = crate::metadata::tvmaze::schedule(http, &date, &region)
                            .await
                            .map_err(unreachable)?;
                        let day = shows_of_day(airings);
                        remember(cache_key, &day);
                        day
                    }
                };
                all.extend(day);
            }
            all
        }
        "album" => {
            let cache_key = format!("album {} {}", range.from, range.to);
            match cached(&cache_key) {
                Some(hit) => hit,
                None => {
                    // Fresh releases take a window around today: as wide as the range reaches.
                    let (before, after): (i64, i64) = sqlx::query_as(
                        "SELECT CAST(julianday(date('now')) - julianday(?1) AS INTEGER),
                                CAST(julianday(?2) - julianday(date('now')) AS INTEGER)",
                    )
                    .bind(&range.from)
                    .bind(&range.to)
                    .fetch_one(&state.db)
                    .await?;
                    let window = before.max(after).max(0) + 1;
                    let releases = crate::metadata::listenbrainz::fresh_releases(
                        http,
                        window,
                        before > 0,
                        after >= 0,
                        &range.from,
                        &range.to,
                    )
                    .await
                    .map_err(unreachable)?;
                    let albums: Vec<Upcoming> = releases
                        .into_iter()
                        .map(|r| Upcoming {
                            date: r.date,
                            kind: "album".into(),
                            provider_id: r.release_group,
                            title: r.title,
                            subtitle: Some(r.artist).filter(|a| !a.is_empty()),
                            overview: None,
                            poster_url: r.cover,
                            genres: Vec::new(),
                            network: None,
                            premiere: false,
                            wanted_id: None,
                        })
                        .collect();
                    remember(cache_key, &albums);
                    albums
                }
            }
        }
        _ => {
            return Err(ApiError::BadRequest(
                "kind must be movie, show or album".into(),
            ));
        }
    };
    let matches = |value: &str, wanted: &Option<String>| {
        wanted
            .as_deref()
            .is_none_or(|w| value.eq_ignore_ascii_case(w.trim()))
    };
    found.retain(|u| {
        (query.genre.is_none() || u.genres.iter().any(|g| matches(g, &query.genre)))
            && (query.network.is_none()
                || u.network
                    .as_deref()
                    .is_some_and(|n| matches(n, &query.network)))
    });
    let provider = match query.kind.as_str() {
        "movie" => "tmdb",
        "album" => "musicbrainz",
        _ => "tvmaze",
    };
    for u in &mut found {
        u.wanted_id = sqlx::query_scalar(
            "SELECT id FROM wanted WHERE kind = ? AND provider = ? AND provider_id = ?",
        )
        .bind(&query.kind)
        .bind(provider)
        .bind(&u.provider_id)
        .fetch_optional(&state.db)
        .await?;
    }
    Ok(Json(found))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_cache_keeps_its_newest_entries_up_to_its_cap() {
        for i in 0..CACHE_CAP + 10 {
            remember(format!("day:{i}"), &[]);
        }
        let cache = CACHE.lock().unwrap();
        assert_eq!(cache.len(), CACHE_CAP);
        assert!(cache.contains_key(&format!("day:{}", CACHE_CAP + 9)));
        assert!(!cache.contains_key("day:0"));
    }
}
