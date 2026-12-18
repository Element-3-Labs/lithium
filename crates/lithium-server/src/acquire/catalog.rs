//! What streaming libraries hold: titles added by provider id, stored as ordinary items without
//! files, filled in by the metadata agent and checked by `availability`.

use std::collections::HashSet;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::Result;
use sqlx::SqlitePool;
use tracing::{info, warn};

use crate::AppState;
use crate::auth::NOW;
use crate::error::ApiError;
use crate::library::{ItemKind, LibraryKind, parse};
use crate::metadata::{self, tmdb, tvmaze};

/// A title as a provider knows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TitleRef {
    /// `tmdb` (movies); `tvmaze`, `thetvdb`, `imdb` or `tmdb` (shows).
    pub provider: String,
    pub id: String,
}

/// The id a library's items use: TMDB for movies, TVmaze for shows (as for folder libraries).
async fn canonical(
    state: &AppState,
    kind: LibraryKind,
    title: &TitleRef,
) -> Result<Option<(String, &'static str)>, ApiError> {
    let id = title.id.trim();
    if id.is_empty() || id.len() > 64 {
        return Err(ApiError::BadRequest("id must be 1 to 64 characters".into()));
    }
    let http = &state.metadata.http;
    Ok(match (kind, title.provider.as_str()) {
        (LibraryKind::Movies, "tmdb") => Some((id.to_owned(), "tmdb")),
        (LibraryKind::Shows, "tvmaze") => Some((id.to_owned(), "tvmaze")),
        (LibraryKind::Shows, source @ ("thetvdb" | "imdb")) => tvmaze::lookup(http, source, id)
            .await?
            .map(|i| (i, "tvmaze")),
        (LibraryKind::Shows, "tmdb") => {
            let settings = metadata::provider_settings(&state.db).await?;
            let Some(key) = settings.tmdb_key else {
                return Err(ApiError::BadRequest(
                    "a TMDB show needs the server's TMDB key".into(),
                ));
            };
            let (tvdb, imdb) = tmdb::tv_ids(http, &key, id).await?;
            let mut found = None;
            for (source, id) in [("thetvdb", tvdb), ("imdb", imdb)] {
                if let Some(id) = id
                    && found.is_none()
                {
                    found = tvmaze::lookup(http, source, &id).await?;
                }
            }
            found.map(|i| (i, "tvmaze"))
        }
        _ => {
            return Err(ApiError::BadRequest(format!(
                "a {} title can't be added by its {} id",
                if kind == LibraryKind::Movies {
                    "movie"
                } else {
                    "show"
                },
                title.provider
            )));
        }
    })
}

/// Adds a title to streaming library `library_id` (of `kind`), or finds it there. Returns its
/// item id and whether it was added. New titles are matched by id and checked as soon as possible.
pub async fn add_title(
    state: &AppState,
    library_id: i64,
    kind: LibraryKind,
    title: &TitleRef,
) -> Result<(i64, bool), ApiError> {
    let Some((id, provider)) = canonical(state, kind, title).await? else {
        return Err(ApiError::BadRequest(format!(
            "no show was found for {} {}",
            title.provider, title.id
        )));
    };
    let (item_kind, label) = match kind {
        LibraryKind::Movies => (ItemKind::Movie, "Movie"),
        _ => (ItemKind::Show, "Show"),
    };
    let key = format!("{provider}:{id}");
    let mut tx = crate::db::begin_write(&state.db).await?;
    let existing: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM items WHERE library_id = ? AND parent_id IS NULL AND kind = ? AND match_key = ?",
    )
    .bind(library_id)
    .bind(item_kind)
    .bind(&key)
    .fetch_optional(&mut *tx)
    .await?;
    if let Some(existing) = existing {
        return Ok((existing, false));
    }
    // Hidden until a release is found; the metadata agent fills in the title by its id, which a
    // provider gave, so it isn't weighed against other candidates (match_confidence set).
    let item: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, provider_id, external_ids,
                            metadata_status, match_confidence, unavailable, added_at)
         VALUES (?, ?, ?, ?, ?, ?, json_object(?, ?), 'pending', 100, 1, {NOW}) RETURNING id"
    )))
    .bind(library_id)
    .bind(item_kind)
    .bind(format!("{label} {id}"))
    .bind(format!("{} {id}", label.to_lowercase()))
    .bind(&key)
    .bind(&id)
    .bind(provider)
    .bind(&id)
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO availability (item_id, next_check_at) VALUES (?, {NOW})"
    )))
    .bind(item)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    state.metadata.request();
    state.availability.request(state);
    Ok((item, true))
}

/// Whether item `item_id` is in a streaming library.
pub async fn is_streaming(db: &SqlitePool, item_id: i64) -> Result<bool> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM items i JOIN libraries l ON l.id = i.library_id
                        WHERE i.id = ? AND l.source = 'indexers')",
    )
    .bind(item_id)
    .fetch_one(db)
    .await?)
}

/// Gives a streaming library's show the seasons and episodes its provider lists, adding the ones
/// missing (with their numbers and air dates); the metadata agent fills in the rest. Episodes are
/// never removed here: one may have someone's progress.
pub async fn sync_episodes(db: &SqlitePool, show_id: i64, show: &tvmaze::ShowMatch) -> Result<()> {
    let mut seasons: Vec<i64> = show.seasons.keys().copied().collect();
    seasons.extend(show.episodes.keys().map(|(season, _)| *season));
    seasons.sort_unstable();
    seasons.dedup();
    let mut tx = crate::db::begin_write(db).await?;
    let library_id: i64 = sqlx::query_scalar("SELECT library_id FROM items WHERE id = ?")
        .bind(show_id)
        .fetch_one(&mut *tx)
        .await?;
    for season in seasons {
        let title = if season == 0 {
            "Specials".to_owned()
        } else {
            format!("Season {season}")
        };
        let season_id = child(
            &mut tx,
            library_id,
            show_id,
            ItemKind::Season,
            &title,
            season,
            None,
        )
        .await?;
        let mut episodes: Vec<_> = show
            .episodes
            .iter()
            .filter(|((s, _), _)| *s == season)
            .collect();
        episodes.sort_unstable_by_key(|((_, e), _)| *e);
        for ((_, number), episode) in episodes {
            let title = format!("Episode {number}");
            child(
                &mut tx,
                library_id,
                season_id,
                ItemKind::Episode,
                &title,
                *number,
                episode.air_date.as_deref(),
            )
            .await?;
        }
    }
    tx.commit().await?;
    Ok(())
}

/// Finds or adds the season or episode numbered `index` under `parent`.
async fn child(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    library_id: i64,
    parent: i64,
    kind: ItemKind,
    title: &str,
    index: i64,
    air_date: Option<&str>,
) -> Result<i64> {
    let key = index.to_string();
    let existing: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM items WHERE library_id = ? AND parent_id = ? AND kind = ? AND match_key = ?",
    )
    .bind(library_id)
    .bind(parent)
    .bind(kind)
    .bind(&key)
    .fetch_optional(&mut **tx)
    .await?;
    if let Some(id) = existing {
        return Ok(id);
    }
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, index_number, air_date,
                            metadata_status, added_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', {NOW}) RETURNING id"
    )))
    .bind(library_id)
    .bind(parent)
    .bind(kind)
    .bind(title)
    .bind(parse::sort_title(title))
    .bind(&key)
    .bind(index)
    .bind(air_date)
    .fetch_one(&mut **tx)
    .await?)
}

/// Pages of each provider list a catalog reads (20 titles a page).
const LIST_PAGES: i64 = 10;
const MOVIE_LISTS: [&str; 5] = [
    "/trending/movie/week",
    "/movie/popular",
    "/movie/top_rated",
    "/movie/now_playing",
    "/movie/upcoming",
];
const SHOW_LISTS: [&str; 4] = [
    "/trending/tv/week",
    "/tv/popular",
    "/tv/top_rated",
    "/tv/on_the_air",
];
/// How often streaming libraries take titles from the provider lists.
const LISTS_EVERY: Duration = Duration::from_secs(24 * 3600);
/// How often the runner looks for libraries due a refresh.
const CHECK_EVERY: Duration = Duration::from_secs(3600);
/// Days of TVmaze schedule a shows library takes without a TMDB key, and the country it uses.
const SCHEDULE_DAYS: i64 = 7;
// shortcut: one country for every server; the server's own region would need a setting.
const SCHEDULE_COUNTRY: &str = "US";

/// Fills streaming libraries from the provider lists in the background: one run per library at a
/// time, apart from the monitor's queue (a run takes minutes of provider calls).
#[derive(Default)]
pub struct Catalog {
    running: Mutex<HashSet<i64>>,
}

impl Catalog {
    /// Takes titles from the provider lists into library `library_id` soon, unless that's running.
    pub fn refresh(self: &Arc<Self>, state: &AppState, library_id: i64) {
        if !self
            .running
            .lock()
            .expect("catalog lock")
            .insert(library_id)
        {
            return;
        }
        let (this, state) = (Arc::clone(self), state.clone());
        tokio::spawn(async move {
            let outcome = fill_lists(&state, library_id).await;
            let error = outcome.as_ref().err().map(|e| format!("{e:#}"));
            match &outcome {
                Ok(added) => info!(library_id, added, "streaming catalog refreshed"),
                Err(e) => warn!(
                    library_id,
                    error = format!("{e:#}"),
                    "streaming catalog refresh failed"
                ),
            }
            // The last refresh is the library's "last scan" (streaming libraries aren't scanned).
            let recorded = sqlx::query(sqlx::AssertSqlSafe(format!(
                "UPDATE libraries SET last_scan_at = CASE WHEN ?1 IS NULL THEN {NOW} ELSE last_scan_at END,
                    last_scan_error = ?1 WHERE id = ?2"
            )))
            .bind(error)
            .bind(library_id)
            .execute(&state.db)
            .await;
            if let Err(e) = recorded {
                warn!(
                    library_id,
                    error = format!("{e:#}"),
                    "cannot record a catalog refresh"
                );
            }
            this.running
                .lock()
                .expect("catalog lock")
                .remove(&library_id);
        });
    }

    /// Waits until no refresh is running (tests).
    pub async fn wait_idle(&self) {
        while !self.running.lock().expect("catalog lock").is_empty() {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }
}

/// Every hour, refreshes the streaming libraries whose lists are on and weren't refreshed today.
pub fn spawn(state: AppState) {
    tokio::spawn(async move {
        let mut every = tokio::time::interval(CHECK_EVERY);
        loop {
            every.tick().await;
            let due: Result<Vec<i64>, sqlx::Error> = sqlx::query_scalar(
                "SELECT id FROM libraries WHERE source = 'indexers' AND catalog_lists
                 AND (last_scan_at IS NULL OR julianday('now') - julianday(last_scan_at) >= ?)",
            )
            .bind(LISTS_EVERY.as_secs_f64() / 86400.0)
            .fetch_all(&state.db)
            .await;
            match due {
                Ok(due) => due
                    .into_iter()
                    .for_each(|id| state.catalog.refresh(&state, id)),
                Err(e) => warn!(error = format!("{e:#}"), "cannot list streaming libraries"),
            }
        }
    });
}

/// Adds the titles of the provider lists to library `library_id`; returns how many were new.
pub async fn fill_lists(state: &AppState, library_id: i64) -> Result<usize> {
    let row: Option<(LibraryKind, bool)> = sqlx::query_as(
        "SELECT kind, catalog_lists FROM libraries WHERE id = ? AND source = 'indexers'",
    )
    .bind(library_id)
    .fetch_optional(&state.db)
    .await?;
    let Some((kind, true)) = row else {
        return Ok(0);
    };
    let http = &state.metadata.http;
    let key = metadata::provider_settings(&state.db).await?.tmdb_key;
    let mut titles: Vec<TitleRef> = Vec::new();
    let mut push = |provider: &str, id: String| {
        let title = TitleRef {
            provider: provider.to_owned(),
            id,
        };
        if !titles.contains(&title) {
            titles.push(title);
        }
    };
    match (&key, kind) {
        (Some(key), LibraryKind::Movies | LibraryKind::Shows) => {
            let lists: &[&str] = if kind == LibraryKind::Movies {
                &MOVIE_LISTS
            } else {
                &SHOW_LISTS
            };
            for path in lists {
                for page in 1..=LIST_PAGES {
                    let (ids, more) = tmdb::list(http, key, path, page).await?;
                    ids.into_iter().for_each(|id| push("tmdb", id.to_string()));
                    if !more {
                        break;
                    }
                }
            }
        }
        (None, LibraryKind::Shows) => {
            let dates: Vec<String> = sqlx::query_scalar(
                "WITH RECURSIVE d(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM d WHERE n + 1 < ?)
                 SELECT date('now', '+' || n || ' days') FROM d",
            )
            .bind(SCHEDULE_DAYS)
            .fetch_all(&state.db)
            .await?;
            for date in dates {
                for airing in tvmaze::schedule(http, &date, SCHEDULE_COUNTRY).await? {
                    push("tvmaze", airing.show_id);
                }
            }
        }
        // No key: movies take titles from RSS feeds and on demand only.
        _ => return Ok(0),
    }
    let mut added = 0;
    for title in titles {
        // TMDB shows map to TVmaze through their TheTVDB or IMDb id; known ones once.
        let title = match cached_show(&state.db, kind, &title).await? {
            Some(known) => known,
            None => title,
        };
        match add_title(state, library_id, kind, &title).await {
            Ok((item, true)) => {
                added += 1;
                remember_show(&state.db, kind, &title_of(&state.db, item).await?, &title).await?;
            }
            Ok((item, false)) => {
                remember_show(&state.db, kind, &title_of(&state.db, item).await?, &title).await?
            }
            // A title a provider can't map (a TMDB show unknown to TVmaze) is skipped.
            Err(ApiError::BadRequest(reason)) => {
                tracing::debug!(?title, reason, "list title skipped")
            }
            Err(e) => return Err(anyhow::anyhow!("{e}")),
        }
    }
    Ok(added)
}

/// The item's provider ref (`tvmaze:169`).
async fn title_of(db: &SqlitePool, item: i64) -> Result<String> {
    Ok(
        sqlx::query_scalar("SELECT match_key FROM items WHERE id = ?")
            .bind(item)
            .fetch_one(db)
            .await?,
    )
}

/// A TMDB show already mapped to its TVmaze id, as a TVmaze ref.
async fn cached_show(
    db: &SqlitePool,
    kind: LibraryKind,
    title: &TitleRef,
) -> Result<Option<TitleRef>> {
    if kind != LibraryKind::Shows || title.provider != "tmdb" {
        return Ok(None);
    }
    let found: Option<(String, String)> = sqlx::query_as(
        "SELECT provider, provider_id FROM catalog_names WHERE kind = 'show' AND name = ? AND year = 0
         AND provider != ''",
    )
    .bind(format!("tmdb:{}", title.id))
    .fetch_optional(db)
    .await?;
    Ok(found.map(|(provider, id)| TitleRef { provider, id }))
}

/// Remembers which TVmaze show a TMDB show is, so the next refresh needs no lookup.
async fn remember_show(
    db: &SqlitePool,
    kind: LibraryKind,
    key: &str,
    title: &TitleRef,
) -> Result<()> {
    if kind != LibraryKind::Shows || title.provider != "tmdb" {
        return Ok(());
    }
    let Some((provider, id)) = key.split_once(':') else {
        return Ok(());
    };
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT OR REPLACE INTO catalog_names (kind, name, year, provider, provider_id, looked_at)
         VALUES ('show', ?, 0, ?, ?, {NOW})"
    )))
    .bind(format!("tmdb:{}", title.id))
    .bind(provider)
    .bind(id)
    .execute(db)
    .await?;
    Ok(())
}

/// How long a release name's lookup is trusted.
const NAME_DAYS: f64 = 7.0;

/// Adds the titles named by recent releases (an indexer's RSS feed) to the streaming libraries
/// that take titles from RSS. Each name is looked up once a week at most; returns how many titles
/// A streaming library taking titles from RSS: its id, kind, and indexers (none: all).
type RssLibrary = (i64, LibraryKind, Option<sqlx::types::Json<Vec<i64>>>);

/// were added.
pub async fn from_releases(
    state: &AppState,
    releases: &[super::indexer::Release],
) -> Result<usize> {
    let libraries: Vec<RssLibrary> = sqlx::query_as(
        "SELECT id, kind, indexer_ids FROM libraries WHERE source = 'indexers' AND catalog_rss",
    )
    .fetch_all(&state.db)
    .await?;
    if libraries.is_empty() {
        return Ok(0);
    }
    let key = metadata::provider_settings(&state.db).await?.tmdb_key;
    let media = crate::api::indexers::media_types(&state.db).await?;
    let mut seen = HashSet::new();
    let mut added = 0;
    for release in releases {
        let info = &release.info;
        let kind = if info.season.is_some() {
            LibraryKind::Shows
        } else {
            LibraryKind::Movies
        };
        let name = parse::normalize(&info.title);
        // Movies are told apart by year; shows by name alone.
        let year = if kind == LibraryKind::Movies {
            info.year.unwrap_or(0)
        } else {
            0
        };
        // The libraries that take this release: its kind, and its indexer among theirs and used
        // for that kind. Each library looks a name up once.
        let media_kind = if kind == LibraryKind::Movies {
            "movie"
        } else {
            "show"
        };
        let takers: Vec<i64> = libraries
            .iter()
            .filter(|(_, k, ids)| {
                *k == kind
                    && crate::api::indexers::takes(
                        &media,
                        ids.as_ref().map(|ids| ids.0.as_slice()),
                        release.indexer_id,
                        media_kind,
                    )
            })
            .map(|(id, ..)| *id)
            .filter(|id| seen.insert((*id, name.clone(), year)))
            .collect();
        if name.is_empty() || takers.is_empty() {
            continue;
        }
        let found = match named(state, kind, &name, year, key.as_deref()).await {
            Ok(found) => found,
            Err(e) => {
                warn!(
                    name,
                    error = format!("{e:#}"),
                    "cannot look up a release name"
                );
                continue;
            }
        };
        let Some(title) = found else { continue };
        for library_id in takers {
            match add_title(state, library_id, kind, &title).await {
                Ok((_, true)) => added += 1,
                Ok(_) => {}
                Err(e) => warn!(?title, error = %e, "cannot add a title from RSS"),
            }
        }
    }
    Ok(added)
}

/// The title a release name stands for: from `catalog_names` when looked up this week, else
/// asked of the providers (TMDB for movies, which needs a key; TVmaze for shows) and remembered,
/// found or not.
async fn named(
    state: &AppState,
    kind: LibraryKind,
    name: &str,
    year: i64,
    key: Option<&str>,
) -> Result<Option<TitleRef>> {
    let label = if kind == LibraryKind::Movies {
        "movie"
    } else {
        "show"
    };
    let cached: Option<(String, String)> = sqlx::query_as(
        "SELECT provider, provider_id FROM catalog_names WHERE kind = ? AND name = ? AND year = ?
         AND julianday('now') - julianday(looked_at) < ?",
    )
    .bind(label)
    .bind(name)
    .bind(year)
    .bind(NAME_DAYS)
    .fetch_optional(&state.db)
    .await?;
    if let Some((provider, id)) = cached {
        return Ok((!provider.is_empty()).then_some(TitleRef { provider, id }));
    }
    let http = &state.metadata.http;
    let found = match kind {
        LibraryKind::Movies => {
            let Some(key) = key else { return Ok(None) };
            tmdb::search_movies(http, key, "en-US", name)
                .await?
                .into_iter()
                .find(|m| {
                    parse::normalize(&m.title) == name
                        && (year == 0 || m.year.is_some_and(|y| (y - year).abs() <= 1))
                })
                .map(|m| TitleRef {
                    provider: "tmdb".into(),
                    id: m.provider_id,
                })
        }
        _ => tvmaze::search_shows(http, name)
            .await?
            .into_iter()
            .find(|s| parse::normalize(&s.title) == name)
            .map(|s| TitleRef {
                provider: "tvmaze".into(),
                id: s.provider_id,
            }),
    };
    // shortcut: names are only ever replaced, never removed; dropping rows older than 30 days
    // would keep the table small on a busy feed.
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT OR REPLACE INTO catalog_names (kind, name, year, provider, provider_id, looked_at)
         VALUES (?, ?, ?, ?, ?, {NOW})"
    )))
    .bind(label)
    .bind(name)
    .bind(year)
    .bind(found.as_ref().map_or("", |t| t.provider.as_str()))
    .bind(found.as_ref().map_or("", |t| t.id.as_str()))
    .execute(&state.db)
    .await?;
    Ok(found)
}
