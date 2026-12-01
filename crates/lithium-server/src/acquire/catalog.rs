//! What streaming libraries hold: titles added by provider id, stored as ordinary items without
//! files, filled in by the metadata agent and checked by `availability`.

use anyhow::Result;
use sqlx::SqlitePool;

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
    let item: i64 = sqlx::query_scalar(&format!(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, provider_id, external_ids,
                            metadata_status, match_confidence, unavailable, added_at)
         VALUES (?, ?, ?, ?, ?, ?, json_object(?, ?), 'pending', 100, 1, {NOW}) RETURNING id"
    ))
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
    sqlx::query(&format!(
        "INSERT INTO availability (item_id, next_check_at) VALUES (?, {NOW})"
    ))
    .bind(item)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    state.metadata.request();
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
    Ok(sqlx::query_scalar(&format!(
        "INSERT INTO items (library_id, parent_id, kind, title, sort_title, match_key, index_number, air_date,
                            metadata_status, added_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', {NOW}) RETURNING id"
    ))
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
