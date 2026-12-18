//! Libraries: folders of media indexed into items.

pub mod artwork;
pub mod genres;
pub mod local;
pub mod lyrics;
pub mod merge;
pub mod move_title;
pub mod organize;
pub mod parse;
pub mod pictures;
pub mod scan;
pub mod upload;

use std::path::Path;

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{CurrentUser, Role};
use crate::error::ApiError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
pub enum LibraryKind {
    Movies,
    Shows,
    Music,
    Other,
    /// Web radio stations, added by hand or from a station directory (see `crate::radio`).
    Radio,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
pub enum ItemKind {
    Movie,
    Show,
    Season,
    Episode,
    Artist,
    Album,
    Track,
    Video,
    /// A web radio station (in a radio library), with its row in `stations`.
    Station,
    /// A radio of music picked by rules (in a radio library), with its row in `mixes`.
    Mix,
}

/// Where a library's titles come from.
#[derive(
    Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema, sqlx::Type,
)]
#[serde(rename_all = "lowercase")]
#[sqlx(rename_all = "lowercase")]
pub enum LibrarySource {
    /// Its folders, scanned.
    #[default]
    Folders,
    /// The server's indexers: a streaming library, never scanned (see `acquire::catalog`).
    Indexers,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct Library {
    pub id: i64,
    pub name: String,
    pub kind: LibraryKind,
    pub source: LibrarySource,
    /// Absolute folder paths on the server (none for a streaming library).
    pub folders: Vec<String>,
    /// Streaming libraries: titles come from the providers' lists, and from the indexers' RSS feeds.
    pub catalog_lists: bool,
    pub catalog_rss: bool,
    /// The indexers searched for its titles; null: every enabled one.
    pub indexer_ids: Option<Vec<i64>>,
    /// Streaming libraries: the audio languages offered (ISO 639-2), each person picking among
    /// them; empty: any.
    pub languages: Vec<String>,
    pub created_at: String,
    /// True while a scan is running.
    pub scanning: bool,
    /// End of the last completed scan (ISO 8601, UTC).
    pub last_scan_at: Option<String>,
    /// Problem found by the last scan, e.g. an unavailable folder.
    pub last_scan_error: Option<String>,
    /// Where downloaded artwork is kept.
    pub artwork_storage: artwork::ArtworkStorage,
    /// JPEG quality of stored artwork (40 to 100); null keeps originals.
    pub artwork_quality: Option<i64>,
    /// Whether Lithium writes .nfo files next to the media.
    pub write_nfo: bool,
    /// Quality profile used for this library's titles by default.
    pub quality_profile_id: Option<i64>,
    /// After an upgrade, delete the older file when Lithium imported it and it is unchanged.
    pub replace_upgrades: bool,
    /// People may download this library's media (when the server and their own permission allow it).
    pub allow_downloads: bool,
    /// This library's naming templates; none uses the server's.
    pub movie_template: Option<String>,
    pub episode_template: Option<String>,
    /// Advanced: also check for changes every so many minutes (15, 60, 360 or 1440), for shares
    /// whose NAS doesn't report changes made on it. Null: only on a change (the default).
    pub check_every_minutes: Option<i64>,
    /// An icon name from the clients' set; null: the kind's icon.
    pub icon: Option<String>,
    pub stats: LibraryStats,
}

#[derive(Debug, Clone, Serialize, ToSchema, sqlx::FromRow)]
pub struct LibraryStats {
    /// Top-level items: movies, shows, artists, videos or stations (radios are in `mix_count`).
    pub item_count: i64,
    /// Radios: endless music picked by rules (Radio libraries only).
    pub mix_count: i64,
    pub file_count: i64,
    /// Total size of the media files in bytes.
    pub total_size: i64,
    /// Items whose metadata is still pending or failed.
    pub metadata_pending: i64,
    /// Items whose metadata is still pending (not failed): the matcher is still at work.
    pub metadata_fetching: i64,
    /// Of those, movies held until a TMDB key is set (none is).
    pub metadata_waiting_key: i64,
    /// Items still queued by a metadata refresh.
    pub metadata_refreshing: i64,
    /// Items whose artwork or NFO is still being moved after a settings change.
    pub artwork_moving: i64,
    /// Items whose pictures are still being made in their usual sizes.
    pub images_generating: i64,
    /// Music whose genres are still being read (tags, MusicBrainz).
    pub genres_reading: i64,
    /// Posters still being fetched from a linked server, while its copy runs.
    pub linked_fetching: i64,
    /// That server's name.
    pub linked_from: Option<String>,
    /// Up to eight top-level items for card artwork: items with posters first, newest matches first.
    #[sqlx(skip)]
    pub samples: Vec<LibrarySample>,
}

#[derive(Debug, Clone, Serialize, ToSchema, sqlx::FromRow)]
pub struct LibrarySample {
    pub id: i64,
    pub title: String,
    pub poster_url: Option<String>,
}

#[derive(sqlx::FromRow)]
struct LibraryRow {
    id: i64,
    name: String,
    kind: LibraryKind,
    source: LibrarySource,
    catalog_lists: bool,
    catalog_rss: bool,
    indexer_ids: Option<sqlx::types::Json<Vec<i64>>>,
    languages: sqlx::types::Json<Vec<String>>,
    created_at: String,
    last_scan_at: Option<String>,
    last_scan_error: Option<String>,
    artwork_storage: artwork::ArtworkStorage,
    artwork_quality: Option<i64>,
    write_nfo: bool,
    quality_profile_id: Option<i64>,
    replace_upgrades: bool,
    allow_downloads: bool,
    movie_template: Option<String>,
    episode_template: Option<String>,
    check_every_minutes: Option<i64>,
    icon: Option<String>,
}

const LIBRARY_COLUMNS: &str = "id, name, kind, source, catalog_lists, catalog_rss, indexer_ids, languages, created_at, last_scan_at, last_scan_error,
    artwork_storage, artwork_quality, write_nfo, quality_profile_id, replace_upgrades,
    allow_downloads, movie_template, episode_template, check_every_minutes, icon";

async fn with_folders(
    state: &AppState,
    row: LibraryRow,
    user: &crate::auth::User,
) -> Result<Library, ApiError> {
    let age = crate::parental::limits_filter("items", user);
    let shown_item = shown("items");
    let folders =
        sqlx::query_scalar("SELECT path FROM library_folders WHERE library_id = ? ORDER BY path")
            .bind(row.id)
            .fetch_all(&state.db)
            .await?;
    let mut stats: LibraryStats = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT
            (SELECT count(*) FROM items WHERE library_id = ?1 AND parent_id IS NULL AND {shown_item}
                AND {age} AND kind != 'mix') AS item_count,
            (SELECT count(*) FROM items WHERE library_id = ?1 AND kind = 'mix' AND {shown_item}) AS mix_count,
            (SELECT count(*) FROM media_files WHERE library_id = ?1) AS file_count,
            (SELECT coalesce(sum(size), 0) FROM media_files WHERE library_id = ?1) AS total_size,
            (SELECT count(*) FROM items WHERE library_id = ?1
                AND metadata_status IN ('pending', 'failed')) AS metadata_pending,
            (SELECT count(*) FROM items WHERE library_id = ?1 AND metadata_status = 'pending') AS metadata_fetching,
            (SELECT count(*) FROM items WHERE library_id = ?1 AND metadata_status = 'pending' AND kind = 'movie'
                AND NOT EXISTS (SELECT 1 FROM settings WHERE key = 'tmdb_api_key' AND value != '')) AS metadata_waiting_key,
            (SELECT count(*) FROM items WHERE library_id = ?1 AND refresh_mode IS NOT NULL) AS metadata_refreshing,
            (SELECT count(*) FROM items WHERE library_id = ?1 AND artwork_pending != 0) AS artwork_moving,
            (SELECT count(*) FROM items WHERE library_id = ?1 AND images_pending != 0) AS images_generating,
            (SELECT count(*) FROM items WHERE library_id = ?1 AND (genre_pending != 0 OR mb_genres_pending != 0)) AS genres_reading,
            (SELECT count(*) FROM items i JOIN libraries l ON l.id = i.library_id WHERE i.library_id = ?1
                AND i.link_id IN (SELECT value FROM json_each(?2)) AND {missing}) AS linked_fetching,
            (SELECT k.server_name FROM links k WHERE k.id IN (SELECT value FROM json_each(?2))
                AND EXISTS (SELECT 1 FROM items i JOIN libraries l ON l.id = i.library_id
                    WHERE i.library_id = ?1 AND i.link_id = k.id AND {missing}) LIMIT 1) AS linked_from",
        missing = crate::linked::MISSING_POSTER,
    )))
    .bind(row.id)
    .bind(crate::linked::copying(state))
    .fetch_one(&state.db)
    .await?;
    stats.samples = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT i.id, i.title, {} AS poster_url
         FROM items i WHERE i.library_id = ? AND i.parent_id IS NULL AND {} AND {}
         ORDER BY poster_url IS NULL, i.metadata_updated_at DESC, i.sort_title LIMIT 8",
        crate::api::items::poster_url("i"),
        shown("i"),
        crate::parental::limits_filter("i", user),
    )))
    .bind(row.id)
    .fetch_all(&state.db)
    .await?;
    Ok(Library {
        stats,
        scanning: state.scanner.is_showing(row.id),
        id: row.id,
        name: row.name,
        kind: row.kind,
        source: row.source,
        folders,
        catalog_lists: row.catalog_lists,
        catalog_rss: row.catalog_rss,
        indexer_ids: row.indexer_ids.map(|ids| ids.0),
        languages: row.languages.0,
        created_at: row.created_at,
        last_scan_at: row.last_scan_at,
        last_scan_error: row.last_scan_error,
        artwork_storage: row.artwork_storage,
        artwork_quality: row.artwork_quality,
        write_nfo: row.write_nfo,
        quality_profile_id: row.quality_profile_id,
        replace_upgrades: row.replace_upgrades,
        allow_downloads: row.allow_downloads,
        movie_template: row.movie_template,
        episode_template: row.episode_template,
        check_every_minutes: row.check_every_minutes,
        icon: row.icon,
    })
}

/// SQL condition hiding movies and shows above a kids profile's age (`max_age`) from the item
/// aliased `item`. Seasons and episodes follow their show; unrated movies and shows are hidden;
/// music and other libraries are governed by library access only. Always true without a limit.
pub fn age_filter(item: &str, max_age: Option<i64>) -> String {
    match max_age {
        None => "1".into(),
        Some(max_age) => format!(
            "((SELECT kind FROM libraries WHERE id = {item}.library_id) IN ('music', 'other')
              OR coalesce({item}.min_age,
                          (SELECT p.min_age FROM items p WHERE p.id = {item}.parent_id),
                          (SELECT g.min_age FROM items p JOIN items g ON g.id = p.parent_id
                           WHERE p.id = {item}.parent_id)) <= {max_age})"
        ),
    }
}

/// "1 library", "3 libraries".
pub fn plural_libraries(n: i64) -> String {
    if n == 1 {
        "1 library".into()
    } else {
        format!("{n} libraries")
    }
}

pub fn is_admin(user: &CurrentUser) -> bool {
    matches!(user.user.role, Role::Owner | Role::Admin)
}

/// SQL condition: `user` may see the library whose id is the SQL expression `library`. Admins
/// see every library; others the ones they were given. The id and role come from the server's
/// own session, never from the request, so they are written into the SQL as numbers.
pub fn library_access(library: &str, user: &CurrentUser) -> String {
    if is_admin(user) {
        "1".into()
    } else {
        format!(
            "EXISTS (SELECT 1 FROM library_access a WHERE a.library_id = {library} AND a.user_id = {})",
            user.user.id
        )
    }
}

/// SQL condition: item alias `item` is shown, not a streaming library's title found without a
/// playable release. A title waiting for its first check is shown (marked "Checking…") once
/// its metadata is in.
pub fn shown(item: &str) -> String {
    format!(
        "({item}.unavailable = 0 OR ({item}.metadata_status = 'matched' AND EXISTS (SELECT 1
            FROM availability sa WHERE sa.item_id = {item}.id AND sa.state = 'pending')))"
    )
}

/// The person's own languages (audio, then spoken) as an SQL list of quoted codes, `NULL` when
/// none. Only codes of three lowercase letters are written into the SQL.
fn own_languages(user: &CurrentUser) -> String {
    let own: Vec<String> = [&user.user.audio_language, &user.user.spoken_language]
        .into_iter()
        .flatten()
        .filter(|c| c.len() == 3 && c.bytes().all(|b| b.is_ascii_lowercase()))
        .map(|c| format!("'{c}'"))
        .collect();
    if own.is_empty() {
        "NULL".into()
    } else {
        own.join(", ")
    }
}

/// SQL expression: the JSON list of the languages `user` sees in the library whose id is the SQL
/// expression `library`, in the library's order: their choice among its languages, else those of
/// its languages they speak (their audio and spoken languages), else all of them. Empty when the
/// library offers any language.
pub fn chosen_languages(library: &str, user: &CurrentUser) -> String {
    let uid = user.user.id;
    let own = own_languages(user);
    format!(
        "(SELECT CASE
            WHEN EXISTS (SELECT 1 FROM library_languages c, json_each(c.languages) cv, json_each(x.languages) xv
                         WHERE c.user_id = {uid} AND c.library_id = x.id AND cv.value = xv.value)
              THEN (SELECT json_group_array(xv.value) FROM json_each(x.languages) xv WHERE xv.value IN
                     (SELECT cv.value FROM library_languages c, json_each(c.languages) cv
                      WHERE c.user_id = {uid} AND c.library_id = x.id))
            WHEN EXISTS (SELECT 1 FROM json_each(x.languages) xv WHERE xv.value IN ({own}))
              THEN (SELECT json_group_array(xv.value) FROM json_each(x.languages) xv WHERE xv.value IN ({own}))
            ELSE x.languages END
          FROM libraries x WHERE x.id = {library})"
    )
}

/// SQL condition: item alias `item` is available in a language `user` sees in its library (or
/// its library offers any language, or its languages aren't known yet).
pub fn in_chosen_language(item: &str, user: &CurrentUser) -> String {
    format!(
        "(NOT EXISTS (SELECT 1 FROM libraries ll WHERE ll.id = {item}.library_id AND ll.languages != '[]')
          OR NOT EXISTS (SELECT 1 FROM availability la WHERE la.item_id = {item}.id AND la.languages != '[]')
          OR EXISTS (SELECT 1 FROM availability la, json_each(la.languages) al
                     WHERE la.item_id = {item}.id
                       AND al.value IN (SELECT value FROM json_each({}))))",
        chosen_languages(&format!("{item}.library_id"), user)
    )
}

/// SQL condition: item alias `item` is in a folder library, not a streaming one (Home's rows of
/// the person's own media).
pub fn own_media(item: &str) -> String {
    format!(
        "EXISTS (SELECT 1 FROM libraries ol WHERE ol.id = {item}.library_id AND ol.source = 'folders')"
    )
}

/// SQL condition: item alias `item` is in a library `user` may see, within their age limit, and
/// [`shown`].
/// Language codes as given (ISO 639-2: three letters), lowercased, without repeats, in order.
pub fn language_codes(list: &[String]) -> Result<Vec<String>, ApiError> {
    let mut codes: Vec<String> = Vec::new();
    for code in list {
        let code = code.trim().to_ascii_lowercase();
        if code.len() != 3 || !code.bytes().all(|b| b.is_ascii_lowercase()) {
            return Err(ApiError::BadRequest(format!(
                "\"{code}\" isn't a language code (three letters, like fre)"
            )));
        }
        if !codes.contains(&code) {
            codes.push(code);
        }
    }
    if codes.len() > 30 {
        return Err(ApiError::BadRequest("at most 30 languages".into()));
    }
    Ok(codes)
}

/// A library icon's name: 1 to 40 lowercase letters, digits and dashes (the clients know the set).
pub fn validate_icon(icon: &str) -> Result<(), ApiError> {
    let fine = (1..=40).contains(&icon.len())
        && icon
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if fine {
        Ok(())
    } else {
        Err(ApiError::BadRequest(
            "an icon is a name of lowercase letters, digits and dashes (at most 40)".into(),
        ))
    }
}

pub fn item_visible(item: &str, user: &CurrentUser) -> String {
    format!(
        "{} AND {} AND {} AND {}",
        in_chosen_language(item, user),
        shown(item),
        library_access(&format!("{item}.library_id"), user),
        crate::parental::limits_filter(item, &user.user)
    )
}

/// The library if it exists and `user` may see it; `404` otherwise (hidden looks missing).
pub async fn visible_library(
    state: &AppState,
    user: &CurrentUser,
    id: i64,
) -> Result<Library, ApiError> {
    let row: Option<LibraryRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {LIBRARY_COLUMNS} FROM libraries l
         WHERE id = ? AND {}",
        library_access("l.id", user)
    )))
    .bind(id)
    .fetch_optional(&state.db)
    .await?;
    with_folders(state, row.ok_or(ApiError::NotFound)?, &user.user).await
}

/// Every library `user` may see, by name.
pub async fn visible_libraries(
    state: &AppState,
    user: &CurrentUser,
) -> Result<Vec<Library>, ApiError> {
    let rows: Vec<LibraryRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {LIBRARY_COLUMNS} FROM libraries l
         WHERE {}
         ORDER BY name COLLATE NOCASE, id",
        library_access("l.id", user)
    )))
    .fetch_all(&state.db)
    .await?;
    let mut libraries = Vec::with_capacity(rows.len());
    for row in rows {
        libraries.push(with_folders(state, row, &user.user).await?);
    }
    Ok(libraries)
}

/// Checks each folder is an absolute, readable directory, or a folder on one of the server's
/// network shares that answers; trims trailing separators and duplicates.
pub async fn validate_folders(
    shares: &crate::share::Shares,
    folders: &[String],
) -> Result<Vec<String>, ApiError> {
    if folders.is_empty() {
        return Err(ApiError::BadRequest(
            "folders must contain at least one folder".into(),
        ));
    }
    let mut valid: Vec<String> = Vec::new();
    for folder in folders {
        let trimmed = folder.trim();
        let checked = if crate::share::is_share(trimmed) {
            share_folder(shares, folder, trimmed).await?
        } else {
            let trimmed = match trimmed.trim_end_matches(['/', '\\']) {
                "" => trimmed,
                t => t,
            };
            let path = Path::new(trimmed);
            if !(path.is_absolute() && path.is_dir()) {
                return Err(ApiError::BadRequest(format!(
                    "folder {folder} must be an absolute path to an existing, readable directory"
                )));
            }
            if let Err(e) = std::fs::read_dir(path) {
                return Err(ApiError::BadRequest(
                    if e.kind() == std::io::ErrorKind::PermissionDenied {
                        // macOS keeps Desktop, Documents, Downloads and external drives behind a permission.
                        format!(
                            "Lithium isn't allowed to read {folder}. On a Mac, allow Lithium under System Settings → Privacy & Security → Files and Folders, then try again"
                        )
                    } else {
                        format!("folder {folder} can't be read: {e}")
                    },
                ));
            }
            trimmed.to_owned()
        };
        if !valid.contains(&checked) {
            valid.push(checked);
        }
    }
    Ok(valid)
}

/// A share folder normalised, once it answers as a folder within the test deadline.
async fn share_folder(
    shares: &crate::share::Shares,
    folder: &str,
    trimmed: &str,
) -> Result<String, ApiError> {
    let addr = crate::share::Addr::parse(trimmed).ok_or_else(|| {
        ApiError::BadRequest(format!(
            "folder {folder} isn't a share address like smb://nas.local/media/Movies"
        ))
    })?;
    let path = addr.to_string();
    let found = tokio::time::timeout(crate::share::TEST_TIMEOUT, shares.stat(&path)).await;
    match found {
        Ok(Ok(meta)) if meta.is_dir => Ok(path),
        Ok(Ok(_)) => Err(ApiError::BadRequest(format!(
            "folder {folder} is a file, not a folder"
        ))),
        Ok(Err(e)) => Err(ApiError::BadRequest(format!(
            "folder {folder} can't be used: {}",
            crate::share::reason(&e)
        ))),
        Err(_) => Err(ApiError::BadRequest(format!(
            "folder {folder} can't be used: it didn't answer in time"
        ))),
    }
}

/// Moves a library folder to a new path holding the same files (a share instead of its mount,
/// say), keeping its items, history and artwork: every stored path under it is rewritten.
pub async fn move_folder(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    from: &str,
    to: &str,
) -> Result<(), ApiError> {
    // `?1`: old prefix, `?2`: new prefix; a path is under the folder when it is the folder or
    // starts with it plus a separator.
    let under = |column: &str| {
        format!("({column} = ?1 OR substr({column}, 1, length(?1) + 1) = ?1 || '/')")
    };
    let moved = |column: &str| format!("?2 || substr({column}, length(?1) + 1)");
    let folder_ids: Vec<i64> = sqlx::query_scalar("SELECT id FROM library_folders WHERE path = ?")
        .bind(from)
        .fetch_all(&mut **tx)
        .await?;
    sqlx::query("UPDATE library_folders SET path = ?2 WHERE path = ?1")
        .bind(from)
        .bind(to)
        .execute(&mut **tx)
        .await?;
    for (table, column, extra) in [
        ("media_files", "path", ""),
        ("items", "match_key", " AND kind = 'track'"),
        ("items", "local_poster", ""),
        ("items", "local_backdrop", ""),
        ("items", "local_nfo", ""),
        ("written_files", "path", ""),
        ("imported_files", "path", ""),
    ] {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE {table} SET {column} = {} WHERE {}{extra}",
            moved(column),
            under(column)
        )))
        .bind(from)
        .bind(to)
        .execute(&mut **tx)
        .await?;
    }
    // The next scan lists the folder afresh.
    for id in folder_ids {
        sqlx::query("DELETE FROM scan_dirs WHERE folder_id = ?")
            .bind(id)
            .execute(&mut **tx)
            .await?;
    }
    Ok(())
}

pub fn validate_name(name: &str) -> Result<String, ApiError> {
    let trimmed = name.trim();
    if (1..=100).contains(&trimmed.chars().count()) {
        Ok(trimmed.to_owned())
    } else {
        Err(ApiError::BadRequest(
            "name must be 1 to 100 characters".into(),
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn folder_validation() {
        let dir = tempfile::tempdir().unwrap();
        let db = sqlx::sqlite::SqlitePoolOptions::new()
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!().run(&db).await.unwrap();
        let shares = crate::share::Shares::new(db, dir.path(), crate::events::EventBus::default());
        let path = dir.path().to_str().unwrap().to_owned();
        let with_slash = format!("{path}/");
        assert_eq!(
            validate_folders(&shares, &[with_slash, path.clone()])
                .await
                .unwrap(),
            vec![path.clone()]
        );

        let file = dir.path().join("file.txt");
        std::fs::write(&file, "").unwrap();
        for bad in [
            file.to_str().unwrap(),
            "relative/path",
            "/does/not/exist",
            "smb://",
            "smb://nas/s/../x",
        ] {
            let err = validate_folders(&shares, &[bad.to_owned()])
                .await
                .unwrap_err();
            assert!(
                matches!(&err, ApiError::BadRequest(d) if d.contains(bad)),
                "{bad}"
            );
        }
        // A share the server doesn't know.
        let err = validate_folders(&shares, &["smb://nas.invalid/media/Movies".to_owned()])
            .await
            .unwrap_err();
        assert!(
            matches!(&err, ApiError::BadRequest(d) if d.contains("smb://nas.invalid/media/Movies")),
            "{err:?}"
        );
        assert!(validate_folders(&shares, &[]).await.is_err());
        assert_eq!(
            validate_folders(&shares, &["/".to_owned()]).await.unwrap(),
            vec!["/".to_owned()]
        );
    }
}
