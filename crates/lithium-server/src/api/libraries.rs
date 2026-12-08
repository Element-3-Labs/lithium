//! Library management, access grants and scans.

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::AppState;
use crate::auth::{CurrentUser, NOW};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::library::{self, Library, LibraryKind, LibrarySource};

#[derive(Debug, Deserialize, ToSchema)]
pub struct CreateLibrary {
    pub name: String,
    pub kind: LibraryKind,
    /// `folders` (default) or `indexers`: a streaming library of movies or shows, with no folders.
    #[serde(default)]
    pub source: LibrarySource,
    /// Absolute paths of existing folders on the server (none for a streaming library).
    #[serde(default)]
    pub folders: Vec<String>,
    /// Streaming libraries: add titles from the providers' lists (default on).
    pub catalog_lists: Option<bool>,
    /// Streaming libraries: add titles found on the indexers' RSS feeds (default on).
    pub catalog_rss: Option<bool>,
    /// Streaming libraries: the indexers searched for their titles; none: every enabled one.
    pub indexer_ids: Option<Vec<i64>>,
    /// Streaming libraries: the audio languages offered (ISO 639-2); none: any.
    pub languages: Option<Vec<String>>,
    /// An icon name from the clients' set; none: the kind's icon.
    pub icon: Option<String>,
}

/// Every id is an existing indexer.
async fn check_indexer_ids(state: &AppState, ids: &[i64]) -> Result<(), ApiError> {
    for id in ids {
        let exists: bool =
            sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM indexers WHERE id = ?)")
                .bind(id)
                .fetch_one(&state.db)
                .await?;
        if !exists {
            return Err(ApiError::BadRequest(format!("there is no indexer {id}")));
        }
    }
    Ok(())
}

/// Tells `"indexer_ids": null` (every indexer) from a missing field (unchanged).
fn present_ids<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<Option<Vec<i64>>>, D::Error> {
    Option::<Vec<i64>>::deserialize(d).map(Some)
}

/// A streaming library holds movies or shows, has no folders, and needs an enabled indexer that
/// allows streaming.
async fn check_streaming(state: &AppState, body: &CreateLibrary) -> Result<(), ApiError> {
    if !matches!(body.kind, LibraryKind::Movies | LibraryKind::Shows) {
        return Err(ApiError::BadRequest(
            "streaming libraries hold movies or shows".into(),
        ));
    }
    if !body.folders.is_empty() {
        return Err(ApiError::BadRequest(
            "a streaming library has no folders".into(),
        ));
    }
    if let Some(ids) = &body.indexer_ids {
        check_indexer_ids(state, ids).await?;
    }
    let indexers: i64 =
        sqlx::query_scalar("SELECT count(*) FROM indexers WHERE enabled AND allow_streaming")
            .fetch_one(&state.db)
            .await?;
    if indexers == 0 {
        return Err(ApiError::BadRequest(
            "a streaming library needs an enabled indexer that allows streaming first".into(),
        ));
    }
    Ok(())
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct UpdateLibrary {
    pub name: Option<String>,
    /// Replaces the folder list (folder libraries only).
    pub folders: Option<Vec<String>>,
    /// Streaming libraries: add titles from the providers' lists.
    pub catalog_lists: Option<bool>,
    /// Streaming libraries: add titles found on the indexers' RSS feeds.
    pub catalog_rss: Option<bool>,
    /// Streaming libraries: the indexers searched for their titles; null: every enabled one.
    #[serde(default, deserialize_with = "present_ids")]
    #[schema(value_type = Option<Vec<i64>>)]
    pub indexer_ids: Option<Option<Vec<i64>>>,
    /// Streaming libraries: the audio languages offered (ISO 639-2); an empty list: any.
    pub languages: Option<Vec<String>>,
    /// Where downloaded artwork is kept; `media` writes files into the library folders.
    pub artwork_storage: Option<library::artwork::ArtworkStorage>,
    /// JPEG quality of stored artwork, 40 to 100; null keeps originals.
    #[serde(default, deserialize_with = "present")]
    #[schema(value_type = Option<i64>)]
    pub artwork_quality: Option<Option<i64>>,
    /// Write .nfo files next to the media (only where none exists).
    pub write_nfo: Option<bool>,
    /// Quality profile used for this library's titles by default.
    pub quality_profile_id: Option<i64>,
    /// After an upgrade, delete the older file when Lithium imported it and it is unchanged.
    pub replace_upgrades: Option<bool>,
    /// People may download this library's media (with the server switch and their own permission).
    pub allow_downloads: Option<bool>,
    /// This library's naming; null (or empty) goes back to the server's.
    #[serde(default, deserialize_with = "present_text")]
    #[schema(value_type = Option<String>)]
    pub movie_template: Option<Option<String>>,
    #[serde(default, deserialize_with = "present_text")]
    #[schema(value_type = Option<String>)]
    pub episode_template: Option<Option<String>>,
    /// Advanced: also check for changes every 15, 60, 360 or 1440 minutes; null turns it off.
    #[serde(default, deserialize_with = "present")]
    #[schema(value_type = Option<i64>)]
    pub check_every_minutes: Option<Option<i64>>,
    /// An icon name from the clients' set; null goes back to the kind's icon.
    #[serde(default, deserialize_with = "present_text")]
    #[schema(value_type = Option<String>)]
    pub icon: Option<Option<String>>,
}

/// The intervals offered for the optional periodic check, in minutes.
const CHECK_EVERY: [i64; 4] = [15, 60, 360, 1440];

fn present_text<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<Option<String>>, D::Error> {
    Option::<String>::deserialize(d)
        .map(|t| Some(t.map(|t| t.trim().to_owned()).filter(|t| !t.is_empty())))
}

/// Tells a field sent as `null` (`Some(None)`) from a missing one (`None`).
fn present<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Option<i64>>, D::Error> {
    Option::<i64>::deserialize(d).map(Some)
}

#[derive(Debug, Deserialize, utoipa::IntoParams)]
#[into_params(parameter_in = Query)]
pub struct DeleteQuery {
    /// Also remove the artwork and .nfo files Lithium wrote into the folders (unchanged ones only).
    #[serde(default)]
    pub remove_written_files: bool,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct LibraryAccess {
    /// Users (role `user`) who may see the library. Owner and admins always can.
    pub user_ids: Vec<i64>,
}

async fn after_folder_change(state: &AppState, library_id: Option<i64>) {
    if let Err(e) = state.scanner.refresh_watchers().await {
        tracing::warn!(error = format!("{e:#}"), "cannot refresh folder watchers");
    }
    if let Some(id) = library_id {
        state.scanner.request(id);
    }
}

/// Libraries the signed-in user can see.
#[utoipa::path(get, path = "/libraries", tag = "libraries", responses((status = 200, body = Vec<Library>)))]
pub async fn list(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<Library>>, ApiError> {
    Ok(Json(library::visible_libraries(&state, &current).await?))
}

/// Creates a library and starts scanning it.
#[utoipa::path(
    operation_id = "create_library",
    post,
    path = "/libraries",
    tag = "libraries",
    request_body = CreateLibrary,
    responses(
        (status = 201, body = Library),
        (status = 400, description = "Invalid name or folder", body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
    )
)]
pub async fn create(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<CreateLibrary>,
) -> Result<(StatusCode, Json<Library>), ApiError> {
    current.require_admin()?;
    let name = library::validate_name(&body.name)?;
    if let Some(icon) = &body.icon {
        library::validate_icon(icon)?;
    }
    let streaming = body.source == LibrarySource::Indexers;
    if !streaming && body.indexer_ids.is_some() {
        return Err(ApiError::BadRequest(
            "only streaming libraries choose indexers".into(),
        ));
    }
    if !streaming && body.languages.is_some() {
        return Err(ApiError::BadRequest(
            "only streaming libraries choose languages".into(),
        ));
    }
    let languages = library::language_codes(body.languages.as_deref().unwrap_or_default())?;
    // A radio library holds stations added one by one (see `api::radio`): no folders, no source.
    let radio = body.kind == LibraryKind::Radio;
    if radio && (streaming || !body.folders.is_empty()) {
        return Err(ApiError::BadRequest(
            "a radio library has no folders: its stations are added one by one".into(),
        ));
    }
    let folders = if streaming {
        check_streaming(&state, &body).await?;
        Vec::new()
    } else if radio {
        Vec::new()
    } else {
        library::validate_folders(&state.shares, &body.folders).await?
    };

    let mut tx = crate::db::begin_write(&state.db).await?;
    let id: i64 = sqlx::query_scalar(&format!(
        "INSERT INTO libraries (name, kind, source, catalog_lists, catalog_rss, indexer_ids, icon, languages, created_at, replace_upgrades, quality_profile_id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, {NOW}, 1, coalesce(
             CASE WHEN ?2 = 'music' THEN (SELECT id FROM quality_profiles WHERE name = 'Music: Any') END,
             (SELECT id FROM quality_profiles ORDER BY id LIMIT 1))) RETURNING id"
    ))
    .bind(&name)
    .bind(body.kind)
    .bind(body.source)
    .bind(body.catalog_lists.unwrap_or(true))
    .bind(body.catalog_rss.unwrap_or(true))
    .bind(body.indexer_ids.as_ref().map(sqlx::types::Json))
    .bind(&body.icon)
    .bind(sqlx::types::Json(&languages))
    .fetch_one(&mut *tx)
    .await?;
    for folder in &folders {
        sqlx::query("INSERT INTO library_folders (library_id, path) VALUES (?, ?)")
            .bind(id)
            .bind(folder)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;

    // A streaming library is never scanned: its catalog fills from the provider lists instead.
    if streaming {
        state.catalog.refresh(&state, id);
    } else if !radio {
        after_folder_change(&state, Some(id)).await;
    }
    Ok((
        StatusCode::CREATED,
        Json(library::visible_library(&state, &current, id).await?),
    ))
}

/// One library.
#[utoipa::path(
    operation_id = "get_library",
    get,
    path = "/libraries/{id}",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id")),
    responses((status = 200, body = Library), (status = 404, body = crate::error::Problem))
)]
pub async fn get(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<Library>, ApiError> {
    Ok(Json(library::visible_library(&state, &current, id).await?))
}

/// Renames a library or replaces its folders (which triggers a scan).
#[utoipa::path(
    operation_id = "update_library",
    patch,
    path = "/libraries/{id}",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id")),
    request_body = UpdateLibrary,
    responses(
        (status = 200, body = Library),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn update(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<UpdateLibrary>,
) -> Result<Json<Library>, ApiError> {
    current.require_admin()?;
    let existing = library::visible_library(&state, &current, id).await?;
    if let Some(ids) = &body.indexer_ids {
        if existing.source != LibrarySource::Indexers {
            return Err(ApiError::BadRequest(
                "only streaming libraries choose indexers".into(),
            ));
        }
        if let Some(ids) = ids {
            check_indexer_ids(&state, ids).await?;
        }
    }
    let languages = match &body.languages {
        Some(_) if existing.source != LibrarySource::Indexers => {
            return Err(ApiError::BadRequest(
                "only streaming libraries choose languages".into(),
            ));
        }
        Some(list) => Some(library::language_codes(list)?),
        None => None,
    };
    let languages_changed = languages.as_ref().is_some_and(|l| *l != existing.languages);
    let name = body
        .name
        .as_deref()
        .map(library::validate_name)
        .transpose()?;
    let folders = match body.folders.as_deref() {
        Some(_) if existing.source == LibrarySource::Indexers => {
            return Err(ApiError::BadRequest(
                "a streaming library has no folders".into(),
            ));
        }
        Some(_) if existing.kind == LibraryKind::Radio => {
            return Err(ApiError::BadRequest(
                "a radio library has no folders".into(),
            ));
        }
        Some(folders) => Some(library::validate_folders(&state.shares, folders).await?),
        None => None,
    };

    if let Some(Some(quality)) = body.artwork_quality
        && !(40..=100).contains(&quality)
    {
        return Err(ApiError::BadRequest(
            "artwork_quality must be 40 to 100".into(),
        ));
    }
    let storage_changed = body
        .artwork_storage
        .is_some_and(|s| s != existing.artwork_storage);
    let quality_changed = body
        .artwork_quality
        .is_some_and(|q| q != existing.artwork_quality);
    let nfo_changed = body.write_nfo.is_some_and(|w| w != existing.write_nfo);
    let writes = body.artwork_storage == Some(library::artwork::ArtworkStorage::Media)
        || body.write_nfo == Some(true);
    if writes && (storage_changed || nfo_changed) {
        let folders = folders.clone().unwrap_or_else(|| existing.folders.clone());
        library::artwork::check_writable(&state.shares, &folders)
            .await
            .map_err(ApiError::BadRequest)?;
    }

    for (template, kind) in [
        (&body.movie_template, "movie"),
        (&body.episode_template, "show"),
    ] {
        if let Some(Some(template)) = template {
            crate::acquire::naming::check_template(template, kind).map_err(ApiError::BadRequest)?;
        }
    }

    let mut tx = crate::db::begin_write(&state.db).await?;
    if let Some(profile) = body.quality_profile_id {
        let updated = sqlx::query(
            "UPDATE libraries SET quality_profile_id = ?1 WHERE id = ?2
             AND EXISTS (SELECT 1 FROM quality_profiles WHERE id = ?1)",
        )
        .bind(profile)
        .bind(id)
        .execute(&mut *tx)
        .await?;
        if updated.rows_affected() == 0 {
            return Err(ApiError::BadRequest(format!(
                "unknown quality profile {profile}"
            )));
        }
    }
    if storage_changed || quality_changed || nfo_changed {
        sqlx::query(
            "UPDATE libraries SET artwork_storage = coalesce(?1, artwork_storage),
                artwork_quality = CASE WHEN ?2 THEN ?3 ELSE artwork_quality END,
                write_nfo = coalesce(?4, write_nfo)
             WHERE id = ?5",
        )
        .bind(body.artwork_storage)
        .bind(body.artwork_quality.is_some())
        .bind(body.artwork_quality.flatten())
        .bind(body.write_nfo)
        .bind(id)
        .execute(&mut *tx)
        .await?;
        // Artwork follows storage and quality (1); NFO files follow the NFO setting (2).
        sqlx::query(
            "UPDATE items SET artwork_pending = CASE WHEN ?1 THEN 1 WHEN artwork_pending = 1 THEN 1 ELSE 2 END
             WHERE library_id = ?2 AND kind != 'track'",
        )
        .bind(storage_changed || quality_changed)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    }
    if let Some(icon) = &body.icon {
        if let Some(icon) = icon {
            library::validate_icon(icon)?;
        }
        sqlx::query("UPDATE libraries SET icon = ? WHERE id = ?")
            .bind(icon)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(every) = body.check_every_minutes {
        if every.is_some_and(|m| !CHECK_EVERY.contains(&m)) {
            return Err(ApiError::BadRequest(
                "check_every_minutes must be 15, 60, 360 or 1440, or null".into(),
            ));
        }
        sqlx::query("UPDATE libraries SET check_every_minutes = ? WHERE id = ?")
            .bind(every)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    sqlx::query(
        "UPDATE libraries SET replace_upgrades = coalesce(?1, replace_upgrades),
            movie_template = CASE WHEN ?2 THEN ?3 ELSE movie_template END,
            episode_template = CASE WHEN ?4 THEN ?5 ELSE episode_template END,
            allow_downloads = coalesce(?7, allow_downloads)
         WHERE id = ?6",
    )
    .bind(body.replace_upgrades)
    .bind(body.movie_template.is_some())
    .bind(body.movie_template.clone().flatten())
    .bind(body.episode_template.is_some())
    .bind(body.episode_template.clone().flatten())
    .bind(id)
    .bind(body.allow_downloads)
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        "UPDATE libraries SET catalog_lists = coalesce(?1, catalog_lists),
            catalog_rss = coalesce(?2, catalog_rss),
            indexer_ids = CASE WHEN ?4 THEN ?5 ELSE indexer_ids END,
            languages = coalesce(?6, languages) WHERE id = ?3",
    )
    .bind(body.catalog_lists)
    .bind(body.catalog_rss)
    .bind(id)
    .bind(body.indexer_ids.is_some())
    .bind(body.indexer_ids.clone().flatten().map(sqlx::types::Json))
    .bind(languages.as_ref().map(sqlx::types::Json))
    .execute(&mut *tx)
    .await?;
    if languages_changed {
        // Its titles are checked again for the languages now offered; people's choices keep
        // only those still offered.
        sqlx::query(&format!(
            "UPDATE availability SET next_check_at = {NOW}
             WHERE item_id IN (SELECT id FROM items WHERE library_id = ?)"
        ))
        .bind(id)
        .execute(&mut *tx)
        .await?;
    }
    if let Some(name) = name {
        sqlx::query("UPDATE libraries SET name = ? WHERE id = ?")
            .bind(name)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    let folders_changed = folders.as_ref().is_some_and(|f| *f != existing.folders);
    if let Some(folders) = folders.filter(|_| folders_changed) {
        let removed: Vec<&String> = existing
            .folders
            .iter()
            .filter(|old| !folders.contains(old))
            .collect();
        let added: Vec<&String> = folders
            .iter()
            .filter(|new| !existing.folders.contains(new))
            .collect();
        // One folder swapped for another (a share instead of its mount, say): its items move along.
        let (removed, added) = match (removed.as_slice(), added.as_slice()) {
            ([from], [to]) => {
                library::move_folder(&mut tx, from, to).await?;
                (Vec::new(), Vec::new())
            }
            _ => (removed, added),
        };
        for old in removed {
            sqlx::query("DELETE FROM library_folders WHERE library_id = ? AND path = ?")
                .bind(id)
                .bind(old)
                .execute(&mut *tx)
                .await?;
        }
        for new in added {
            sqlx::query("INSERT INTO library_folders (library_id, path) VALUES (?, ?)")
                .bind(id)
                .bind(new)
                .execute(&mut *tx)
                .await?;
        }
    }
    tx.commit().await?;

    if folders_changed {
        after_folder_change(&state, Some(id)).await;
    }
    if storage_changed || quality_changed || nfo_changed {
        state.metadata.request();
    }
    if languages_changed {
        state.availability.request(&state);
    }
    Ok(Json(library::visible_library(&state, &current, id).await?))
}

/// Deletes a library and its index. Files on disk are not touched.
#[utoipa::path(
    operation_id = "delete_library",
    delete,
    path = "/libraries/{id}",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id"), DeleteQuery),
    responses(
        (status = 204, description = "Library deleted"),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn delete(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    crate::error::ApiQuery(query): crate::error::ApiQuery<DeleteQuery>,
) -> Result<StatusCode, ApiError> {
    current.require_admin()?;
    if query.remove_written_files {
        let written: Vec<String> =
            sqlx::query_scalar("SELECT path FROM written_files WHERE library_id = ?")
                .bind(id)
                .fetch_all(&state.db)
                .await?;
        for path in written {
            library::artwork::remove_ours(&state.db, &state.shares, std::path::Path::new(&path))
                .await?;
        }
    }
    let result = sqlx::query("DELETE FROM libraries WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    if result.rows_affected() == 0 {
        return Err(ApiError::NotFound);
    }
    after_folder_change(&state, None).await;
    Ok(StatusCode::NO_CONTENT)
}

/// Starts a scan of the library.
#[utoipa::path(
    operation_id = "scan_library",
    post,
    path = "/libraries/{id}/scan",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id")),
    responses(
        (status = 202, description = "Scan started"),
        (status = 403, body = crate::error::Problem),
        (status = 409, description = "A streaming library isn't scanned", body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn scan(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    current.require_admin()?;
    let existing = library::visible_library(&state, &current, id).await?;
    if existing.source == LibrarySource::Indexers {
        return Err(ApiError::Conflict(
            "a streaming library isn't scanned: its titles come from the indexers".into(),
        ));
    }
    if existing.kind == LibraryKind::Radio {
        return Err(ApiError::Conflict(
            "a radio library isn't scanned: its stations are added one by one".into(),
        ));
    }
    // Asked for: offline folders are tried again, everything listed and every file checked.
    state.scanner.retry_offline();
    state.scanner.request_mode(id, library::scan::Mode::Deep);
    Ok(StatusCode::ACCEPTED)
}

/// The languages a streaming library offers, and those the person sees.
#[derive(Debug, Serialize, ToSchema)]
pub struct LibraryLanguages {
    /// What the library offers (ISO 639-2); empty: any language.
    pub offered: Vec<String>,
    /// What the person sees, among `offered`.
    pub chosen: Vec<String>,
    /// Whether `chosen` is the person's own choice, not their languages by default.
    pub own_choice: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct ChooseLanguages {
    /// Among the library's languages; empty: back to the person's own languages.
    pub languages: Vec<String>,
}

async fn library_languages(
    state: &AppState,
    current: &CurrentUser,
    id: i64,
) -> Result<LibraryLanguages, ApiError> {
    let offered = library::visible_library(state, current, id)
        .await?
        .languages;
    let (chosen, own_choice): (String, bool) = sqlx::query_as(&format!(
        "SELECT {}, EXISTS (SELECT 1 FROM library_languages WHERE user_id = ? AND library_id = ?)",
        library::chosen_languages("?", current)
    ))
    .bind(id)
    .bind(current.user.id)
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    Ok(LibraryLanguages {
        offered,
        chosen: serde_json::from_str(&chosen).map_err(anyhow::Error::from)?,
        own_choice,
    })
}

/// The languages a streaming library offers and those the person sees in it.
#[utoipa::path(
    operation_id = "get_library_languages",
    get,
    path = "/libraries/{id}/languages",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id")),
    responses((status = 200, body = LibraryLanguages), (status = 404, body = crate::error::Problem))
)]
pub async fn get_languages(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<LibraryLanguages>, ApiError> {
    Ok(Json(library_languages(&state, &current, id).await?))
}

/// Chooses the languages the person sees in a streaming library, among those it offers.
#[utoipa::path(
    operation_id = "choose_library_languages",
    put,
    path = "/libraries/{id}/languages",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id")),
    request_body = ChooseLanguages,
    responses(
        (status = 200, body = LibraryLanguages),
        (status = 400, description = "A language the library doesn't offer", body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn choose_languages(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<ChooseLanguages>,
) -> Result<Json<LibraryLanguages>, ApiError> {
    let offered = library::visible_library(&state, &current, id)
        .await?
        .languages;
    let languages = library::language_codes(&body.languages)?;
    if let Some(other) = languages.iter().find(|l| !offered.contains(l)) {
        return Err(ApiError::BadRequest(format!(
            "this library doesn't offer \"{other}\""
        )));
    }
    if languages.is_empty() {
        sqlx::query("DELETE FROM library_languages WHERE user_id = ? AND library_id = ?")
            .bind(current.user.id)
            .bind(id)
            .execute(&state.db)
            .await?;
    } else {
        sqlx::query(
            "INSERT INTO library_languages (user_id, library_id, languages) VALUES (?, ?, ?)
             ON CONFLICT (user_id, library_id) DO UPDATE SET languages = excluded.languages",
        )
        .bind(current.user.id)
        .bind(id)
        .bind(sqlx::types::Json(&languages))
        .execute(&state.db)
        .await?;
    }
    Ok(Json(library_languages(&state, &current, id).await?))
}

/// Users granted access to the library.
#[utoipa::path(
    operation_id = "get_library_access",
    get,
    path = "/libraries/{id}/access",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id")),
    responses((status = 200, body = LibraryAccess), (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem))
)]
pub async fn get_access(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<Json<LibraryAccess>, ApiError> {
    current.require_admin()?;
    library::visible_library(&state, &current, id).await?;
    let user_ids = sqlx::query_scalar(
        "SELECT user_id FROM library_access WHERE library_id = ? ORDER BY user_id",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    Ok(Json(LibraryAccess { user_ids }))
}

/// Replaces the users granted access to the library.
#[utoipa::path(
    operation_id = "set_library_access",
    put,
    path = "/libraries/{id}/access",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id")),
    request_body = LibraryAccess,
    responses(
        (status = 200, body = LibraryAccess),
        (status = 400, description = "Unknown user id", body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn set_access(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(mut body): ApiJson<LibraryAccess>,
) -> Result<Json<LibraryAccess>, ApiError> {
    current.require_admin()?;
    library::visible_library(&state, &current, id).await?;
    body.user_ids.sort_unstable();
    body.user_ids.dedup();

    let mut tx = crate::db::begin_write(&state.db).await?;
    sqlx::query("DELETE FROM library_access WHERE library_id = ?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    for user_id in &body.user_ids {
        let exists: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM users WHERE id = ?)")
            .bind(user_id)
            .fetch_one(&mut *tx)
            .await?;
        if !exists {
            return Err(ApiError::BadRequest(format!("unknown user id {user_id}")));
        }
        sqlx::query("INSERT INTO library_access (library_id, user_id) VALUES (?, ?)")
            .bind(id)
            .bind(user_id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(Json(body))
}

/// Refreshes the metadata of a whole library, keeping matches.
#[utoipa::path(
    operation_id = "refresh_library_metadata",
    post,
    path = "/libraries/{id}/metadata/refresh",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id"), crate::api::items::RefreshQuery),
    responses(
        (status = 202, description = "Refresh queued", body = crate::api::items::Queued),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn refresh_metadata(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    crate::error::ApiQuery(query): crate::error::ApiQuery<crate::api::items::RefreshQuery>,
) -> Result<(StatusCode, Json<crate::api::items::Queued>), ApiError> {
    current.require_admin()?;
    library::visible_library(&state, &current, id).await?;
    crate::api::items::queue(&state, crate::metadata::RefreshScope::Library(id), query).await
}

/// Refreshes the metadata of every library, keeping matches.
#[utoipa::path(
    operation_id = "refresh_all_metadata",
    post,
    path = "/metadata/refresh",
    tag = "libraries",
    params(crate::api::items::RefreshQuery),
    responses(
        (status = 202, description = "Refresh queued", body = crate::api::items::Queued),
        (status = 403, body = crate::error::Problem),
    )
)]
pub async fn refresh_all_metadata(
    State(state): State<AppState>,
    current: CurrentUser,
    crate::error::ApiQuery(query): crate::error::ApiQuery<crate::api::items::RefreshQuery>,
) -> Result<(StatusCode, Json<crate::api::items::Queued>), ApiError> {
    current.require_admin()?;
    crate::api::items::queue(&state, crate::metadata::RefreshScope::All, query).await
}

/// A title to add to a streaming library, by a provider's id.
#[derive(Debug, Deserialize, ToSchema)]
pub struct NewTitle {
    /// `tmdb` for a movie; `tvmaze`, `thetvdb`, `imdb` or `tmdb` for a show.
    pub provider: String,
    pub id: String,
}

/// Adds a title to a streaming library (anyone who can see it), or finds it there; it is checked
/// for a release at once. `201` with the item when added, `200` when it was there already.
#[utoipa::path(
    operation_id = "add_library_title",
    post,
    path = "/libraries/{id}/titles",
    tag = "libraries",
    params(("id" = i64, Path, description = "Library id")),
    request_body = NewTitle,
    responses(
        (status = 201, body = crate::api::items::Item),
        (status = 200, body = crate::api::items::Item),
        (status = 400, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
    )
)]
pub async fn add_title(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<NewTitle>,
) -> Result<(StatusCode, Json<crate::api::items::Item>), ApiError> {
    let library = library::visible_library(&state, &current, id).await?;
    if library.source != LibrarySource::Indexers {
        return Err(ApiError::BadRequest(
            "titles are added only to streaming libraries".into(),
        ));
    }
    let title = crate::acquire::catalog::TitleRef {
        provider: body.provider.trim().to_lowercase(),
        id: body.id,
    };
    let (item, added) =
        crate::acquire::catalog::add_title(&state, id, library.kind, &title).await?;
    // Asked for by someone: checked at once, not behind the queue (again, when none was found
    // over an hour ago).
    crate::acquire::availability::ask_again(&state, item).await?;
    let checking = state.clone();
    tokio::spawn(async move {
        if let Err(e) = crate::acquire::availability::check_now(&checking, item).await {
            tracing::warn!(
                item,
                error = format!("{e:#}"),
                "checking an added title failed"
            );
        }
    });
    let status = if added {
        StatusCode::CREATED
    } else {
        StatusCode::OK
    };
    Ok((
        status,
        Json(crate::api::items::visible_item(&state, &current, item).await?),
    ))
}
