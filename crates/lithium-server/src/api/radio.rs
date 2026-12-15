//! Radio libraries' stations and radios: searching the station directory, adding, editing and
//! removing stations and radios (owners and admins), and the next tracks of a radio. Everyone who
//! sees the library lists them as its items.

use axum::Json;
use axum::body::Bytes;
use axum::extract::State;
use axum::extract::rejection::BytesRejection;
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};

use crate::AppState;
use crate::api::items::{Item, Playable, visible_item};
use crate::auth::Admin;
use crate::auth::{CurrentUser, NOW};
use crate::error::{ApiError, ApiJson, ApiPath, ApiQuery};
use crate::library::{self, ItemKind, LibraryKind};
use crate::radio::mix::{self, MixRules, SuggestedRadio};
use crate::radio::{self, DirectoryStation};

const MAX_NAME: usize = 200;
const MAX_URL: usize = 2000;
const MAX_GENRES: usize = 8;
const MAX_GENRE: usize = 40;
const MAX_COUNTRY: usize = 60;

#[derive(Debug, Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct SearchQuery {
    /// Words of the station's name.
    #[serde(default)]
    pub q: String,
    /// Country code (`FR`, `US`…).
    pub country: Option<String>,
    /// A genre (`jazz`).
    pub tag: Option<String>,
}

fn directory_down(e: anyhow::Error) -> ApiError {
    tracing::warn!(error = %e, "station directory unreachable");
    ApiError::Rejected(
        StatusCode::BAD_GATEWAY,
        "The station directory (Radio Browser) can't be reached right now. Try again later, or add the \
         station under Enter it yourself."
            .into(),
    )
}

fn filled(text: Option<&str>) -> Option<&str> {
    text.map(str::trim).filter(|t| !t.is_empty())
}

/// Stations of the directory (Radio Browser) matching a name, a country or a genre (owners and
/// admins, who pick the ones to add).
#[utoipa::path(operation_id = "search_radio", get, path = "/radio/search", tag = "radio",
    params(SearchQuery),
    responses((status = 200, body = Vec<DirectoryStation>), (status = 403, body = crate::error::Problem),
        (status = 502, body = crate::error::Problem)))]
pub async fn search(
    State(state): State<AppState>,
    _: Admin,
    ApiQuery(query): ApiQuery<SearchQuery>,
) -> Result<Json<Vec<DirectoryStation>>, ApiError> {
    let found = radio::search(
        &state.metadata.http,
        query.q.trim(),
        filled(query.country.as_deref()),
        filled(query.tag.as_deref()),
    )
    .await
    .map_err(directory_down)?;
    Ok(Json(found))
}

/// A station to add: one of the directory (`directory_id`), or one entered by hand (`name` and `url`).
#[derive(Debug, Deserialize, ToSchema)]
pub struct NewStation {
    pub directory_id: Option<String>,
    pub name: Option<String>,
    /// The stream, or a `.pls`/`.m3u` playlist of it.
    pub url: Option<String>,
    pub logo_url: Option<String>,
    pub homepage: Option<String>,
    pub genres: Option<Vec<String>>,
    /// Where it broadcasts from, as people say it ("France").
    pub country: Option<String>,
}

/// Changes to a station; fields left out keep their value, an empty logo, homepage or country
/// removes it.
#[derive(Debug, Deserialize, ToSchema)]
pub struct StationChange {
    pub name: Option<String>,
    pub url: Option<String>,
    pub logo_url: Option<String>,
    pub homepage: Option<String>,
    pub genres: Option<Vec<String>>,
    pub country: Option<String>,
}

fn check_name(name: &str) -> Result<String, ApiError> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > MAX_NAME {
        return Err(ApiError::BadRequest(format!(
            "a station's name has 1 to {MAX_NAME} characters"
        )));
    }
    Ok(name.to_owned())
}

/// An optional web address: `None` when empty, refused when it isn't http(s).
fn check_link(url: Option<&str>, what: &str) -> Result<Option<String>, ApiError> {
    match filled(url) {
        None => Ok(None),
        Some(url) if url.len() <= MAX_URL && radio::web_url(url) => Ok(Some(url.to_owned())),
        Some(_) => Err(ApiError::BadRequest(format!(
            "the {what} must be an http or https address"
        ))),
    }
}

/// An optional country: `None` when empty, at most [`MAX_COUNTRY`] characters.
fn check_country(country: Option<&str>) -> Result<Option<String>, ApiError> {
    match filled(country) {
        Some(c) if c.chars().count() > MAX_COUNTRY => Err(ApiError::BadRequest(format!(
            "a country has at most {MAX_COUNTRY} characters"
        ))),
        c => Ok(c.map(str::to_owned)),
    }
}

fn check_genres(genres: &[String]) -> Result<Vec<String>, ApiError> {
    let genres: Vec<String> = genres
        .iter()
        .map(|g| g.trim().to_owned())
        .filter(|g| !g.is_empty())
        .collect();
    if genres.len() > MAX_GENRES || genres.iter().any(|g| g.chars().count() > MAX_GENRE) {
        return Err(ApiError::BadRequest(format!(
            "at most {MAX_GENRES} genres of {MAX_GENRE} characters"
        )));
    }
    Ok(genres)
}

/// The stream `url` plays (a playlist resolved), or 400 when it doesn't answer.
async fn reachable(state: &AppState, url: &str) -> Result<String, ApiError> {
    let url = check_link(Some(url), "stream URL")?
        .ok_or_else(|| ApiError::BadRequest("a station needs its stream URL".into()))?;
    radio::resolve(&state.metadata.http, &url)
        .await
        .map_err(|e| {
            tracing::info!(url, error = %e, "station unreachable");
            ApiError::BadRequest("This station can't be reached".into())
        })
}

/// 409 when the library already has this stream or directory station (other than `except`).
async fn not_there(
    state: &AppState,
    library_id: i64,
    url: &str,
    directory_id: Option<&str>,
    except: i64,
) -> Result<(), ApiError> {
    let taken: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM stations st JOIN items i ON i.id = st.item_id
         WHERE i.library_id = ? AND i.id != ? AND (st.url = ? OR st.directory_id = ?))",
    )
    .bind(library_id)
    .bind(except)
    .bind(url)
    .bind(directory_id)
    .fetch_one(&state.db)
    .await?;
    if taken {
        return Err(ApiError::Conflict(
            "This station is already in the library".into(),
        ));
    }
    Ok(())
}

/// Keeps the station's logo as its poster (or removes it with `None`). A logo that can't be read
/// leaves the station without one.
async fn set_logo(state: &AppState, id: i64, url: Option<&str>) -> Result<(), ApiError> {
    let logo = match url {
        Some(url) => radio::logo(&state.metadata.http, url).await,
        None => None,
    };
    store_logo(state, id, logo).await
}

/// Keeps `logo` (its bytes and file extension) as the station's poster, or removes it with `None`.
async fn store_logo(
    state: &AppState,
    id: i64,
    logo: Option<(Vec<u8>, String)>,
) -> Result<(), ApiError> {
    let dir = state.metadata.images_dir.join(id.to_string());
    let _ = tokio::fs::remove_dir_all(&dir).await;
    let mut path = None;
    let mut colors = None;
    if let Some((bytes, ext)) = logo {
        tokio::fs::create_dir_all(&dir)
            .await
            .map_err(anyhow::Error::from)?;
        let file = dir.join(format!("station-logo.{ext}"));
        tokio::fs::write(&file, &bytes)
            .await
            .map_err(anyhow::Error::from)?;
        path = Some(file.to_string_lossy().into_owned());
        // Its colours tint the page and theme the app while it plays; a picture they can't be
        // read from leaves it without, like any title.
        colors = tokio::task::spawn_blocking(move || crate::metadata::palette::from_bytes(&bytes))
            .await
            .map_err(anyhow::Error::from)?
            .ok()
            .map(|p| serde_json::to_string(&p))
            .transpose()
            .map_err(anyhow::Error::from)?;
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64);
    // The usual sizes are made again from the new picture (`library::pictures`).
    sqlx::query(
        "UPDATE items SET local_poster = ?, local_mtime = ?, colors = ?, images_pending = ? WHERE id = ?",
    )
    .bind(&path)
    .bind(now)
    .bind(colors)
    .bind(path.is_some())
    .bind(id)
    .execute(&state.db)
    .await?;
    if path.is_some() {
        crate::library::pictures::request();
    }
    Ok(())
}

/// Adds a station to a radio library, from the directory or by hand, once its stream answers.
#[utoipa::path(operation_id = "add_station", post, path = "/libraries/{id}/stations", tag = "radio",
    params(("id" = i64, Path, description = "Radio library id")),
    request_body = NewStation,
    responses((status = 201, body = Item), (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem),
        (status = 409, body = crate::error::Problem), (status = 502, body = crate::error::Problem)))]
pub async fn add(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(library_id): ApiPath<i64>,
    ApiJson(body): ApiJson<NewStation>,
) -> Result<(StatusCode, Json<Item>), ApiError> {
    if library::visible_library(&state, &current, library_id)
        .await?
        .kind
        != LibraryKind::Radio
    {
        return Err(ApiError::BadRequest(
            "stations go in a radio library".into(),
        ));
    }
    let station = match filled(body.directory_id.as_deref()) {
        Some(directory_id) => radio::station(&state.metadata.http, directory_id)
            .await
            .map_err(directory_down)?
            .ok_or_else(|| {
                ApiError::BadRequest("The station directory doesn't know this station".into())
            })?,
        None => DirectoryStation {
            directory_id: String::new(),
            name: check_name(body.name.as_deref().unwrap_or_default())?,
            url: body.url.clone().unwrap_or_default(),
            homepage: check_link(body.homepage.as_deref(), "homepage")?,
            logo_url: check_link(body.logo_url.as_deref(), "logo")?,
            country: check_country(body.country.as_deref())?,
            genres: check_genres(body.genres.as_deref().unwrap_or_default())?,
            codec: None,
            bitrate: None,
        },
    };
    let directory_id = filled(Some(&station.directory_id)).map(str::to_owned);
    not_there(&state, library_id, &station.url, directory_id.as_deref(), 0).await?;
    let url = reachable(&state, &station.url).await?;
    not_there(&state, library_id, &url, directory_id.as_deref(), 0).await?;

    let match_key = match &directory_id {
        Some(id) => format!("radio:{id}"),
        None => format!("url:{url}"),
    };
    let mut tx = crate::db::begin_write(&state.db).await?;
    // Never matched nor given details: a station's info is what was entered or found.
    let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, genres, metadata_status,
             details_status, added_at)
         VALUES (?, 'station', ?, ?, ?, ?, 'none', 'none', {NOW}) RETURNING id"
    )))
    .bind(library_id)
    .bind(&station.name)
    .bind(library::parse::sort_title(&station.name))
    .bind(&match_key)
    .bind(sqlx::types::Json(&station.genres))
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query(
        "INSERT INTO stations (item_id, url, homepage, logo_url, country, codec, bitrate, directory_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(id)
    .bind(&url)
    .bind(&station.homepage)
    .bind(&station.logo_url)
    .bind(&station.country)
    .bind(&station.codec)
    .bind(station.bitrate)
    .bind(&directory_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    set_logo(&state, id, station.logo_url.as_deref()).await?;
    Ok((
        StatusCode::CREATED,
        Json(visible_item(&state, &current, id).await?),
    ))
}

/// A station the caller (an admin) may change: its library id; 404 otherwise.
async fn station_library(
    state: &AppState,
    current: &CurrentUser,
    id: i64,
) -> Result<i64, ApiError> {
    current.require_admin()?;
    let library_id: i64 =
        sqlx::query_scalar("SELECT library_id FROM items WHERE id = ? AND kind = 'station'")
            .bind(id)
            .fetch_optional(&state.db)
            .await?
            .ok_or(ApiError::NotFound)?;
    library::visible_library(state, current, library_id).await?;
    Ok(library_id)
}

/// Changes a station's name, stream, logo, homepage, country or genres.
#[utoipa::path(operation_id = "update_station", patch, path = "/stations/{id}", tag = "radio",
    params(("id" = i64, Path, description = "Station (item) id")),
    request_body = StationChange,
    responses((status = 200, body = Item), (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem),
        (status = 409, body = crate::error::Problem)))]
pub async fn update(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<StationChange>,
) -> Result<Json<Item>, ApiError> {
    let library_id = station_library(&state, &current, id).await?;
    let name = body.name.as_deref().map(check_name).transpose()?;
    let genres = body.genres.as_deref().map(check_genres).transpose()?;
    let country = match &body.country {
        Some(country) => Some(check_country(Some(country))?),
        None => None,
    };
    let homepage = match &body.homepage {
        Some(link) => Some(check_link(Some(link), "homepage")?),
        None => None,
    };
    let logo = match &body.logo_url {
        Some(link) => Some(check_link(Some(link), "logo")?),
        None => None,
    };
    let url = match &body.url {
        Some(url) => {
            let url = reachable(&state, url).await?;
            not_there(&state, library_id, &url, None, id).await?;
            Some(url)
        }
        None => None,
    };
    let mut tx = crate::db::begin_write(&state.db).await?;
    if let Some(name) = &name {
        sqlx::query("UPDATE items SET title = ?, sort_title = ? WHERE id = ?")
            .bind(name)
            .bind(library::parse::sort_title(name))
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(genres) = &genres {
        sqlx::query("UPDATE items SET genres = ? WHERE id = ?")
            .bind(sqlx::types::Json(genres))
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    // A changed stream is no longer the directory's station: the match key follows the URL.
    if let Some(url) = &url {
        sqlx::query(
            "UPDATE stations SET url = ?,
                 directory_id = CASE WHEN url = ? THEN directory_id END WHERE item_id = ?",
        )
        .bind(url)
        .bind(url)
        .bind(id)
        .execute(&mut *tx)
        .await?;
        sqlx::query(
            "UPDATE items SET match_key = coalesce(
                 (SELECT 'radio:' || directory_id FROM stations WHERE item_id = ?1), 'url:' || ?2)
             WHERE id = ?1",
        )
        .bind(id)
        .bind(url)
        .execute(&mut *tx)
        .await?;
    }
    if let Some(homepage) = &homepage {
        sqlx::query("UPDATE stations SET homepage = ? WHERE item_id = ?")
            .bind(homepage)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(country) = &country {
        sqlx::query("UPDATE stations SET country = ? WHERE item_id = ?")
            .bind(country)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(logo) = &logo {
        sqlx::query("UPDATE stations SET logo_url = ? WHERE item_id = ?")
            .bind(logo)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    if let Some(logo) = logo {
        set_logo(&state, id, logo.as_deref()).await?;
    }
    Ok(Json(visible_item(&state, &current, id).await?))
}

/// Largest logo side kept: a tile's size on a big screen.
const LOGO_SIDE: u32 = 512;

/// Sets a station's logo from an uploaded image (JPEG, PNG or WebP body, up to 10 MB), in place of
/// its logo address. It must be square; kept as a PNG at most 512 px on a side, transparency and all.
#[utoipa::path(operation_id = "upload_station_logo", put, path = "/stations/{id}/logo", tag = "radio",
    params(("id" = i64, Path, description = "Station (item) id")),
    request_body(content = Vec<u8>, content_type = "image/*", description = "JPEG, PNG or WebP"),
    responses((status = 200, body = Item), (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem),
        (status = 413, description = "Larger than 10 MB", body = crate::error::Problem)))]
pub async fn upload_logo(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    body: Result<Bytes, BytesRejection>,
) -> Result<Json<Item>, ApiError> {
    station_library(&state, &current, id).await?;
    let body = body.map_err(|e| ApiError::Rejected(e.status(), e.body_text()))?;
    if body.is_empty() {
        return Err(ApiError::BadRequest(
            "send the logo as the request body".into(),
        ));
    }
    let png = tokio::task::spawn_blocking(move || -> Result<Vec<u8>, ApiError> {
        let image = crate::api::avatars::decode(&body, "the logo")?;
        let (width, height) = (image.width(), image.height());
        // Station tiles are square: a logo of another shape would be cropped or float in space.
        if width.abs_diff(height) > width.max(height) / 100 {
            return Err(ApiError::BadRequest(format!(
                "The logo must be square: this one is {width} × {height} pixels"
            )));
        }
        let image = if image.width().max(image.height()) > LOGO_SIDE {
            image.resize(
                LOGO_SIDE,
                LOGO_SIDE,
                image::imageops::FilterType::CatmullRom,
            )
        } else {
            image
        };
        let mut png = Vec::new();
        image
            .write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
            .map_err(|e| ApiError::Internal(e.into()))?;
        Ok(png)
    })
    .await
    .map_err(|e| ApiError::Internal(e.into()))??;
    // The upload replaces the logo address: nothing fetches over it later.
    sqlx::query("UPDATE stations SET logo_url = NULL WHERE item_id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    store_logo(&state, id, Some((png, "png".into()))).await?;
    Ok(Json(visible_item(&state, &current, id).await?))
}

/// Removes a station from its library.
#[utoipa::path(operation_id = "delete_station", delete, path = "/stations/{id}", tag = "radio",
    params(("id" = i64, Path, description = "Station (item) id")),
    responses((status = 204), (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem)))]
pub async fn delete(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    station_library(&state, &current, id).await?;
    sqlx::query("DELETE FROM items WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    let _ = tokio::fs::remove_dir_all(state.metadata.images_dir.join(id.to_string())).await;
    Ok(StatusCode::NO_CONTENT)
}

/// What a radio plays from: exactly one of a saved radio (`mix`), an artist, album or track to
/// start from (`seed`), one whose sound it follows (`sound`), a ready-made radio (`suggested`, its key) or rules not saved yet
/// (`rules`, to preview them).
#[derive(Debug, Clone, Default, Deserialize, Serialize, ToSchema)]
pub struct RadioSource {
    pub mix: Option<i64>,
    pub seed: Option<i64>,
    /// An artist, album or track whose sound the radio follows (sonic analysis).
    pub sound: Option<i64>,
    pub suggested: Option<String>,
    pub rules: Option<MixRules>,
}

/// A radio's next tracks: its source, and the tracks just played (newest last, at most 500).
#[derive(Debug, Deserialize, ToSchema)]
pub struct NextTracks {
    pub source: RadioSource,
    #[serde(default)]
    pub exclude: Vec<i64>,
}

/// The rules `source` plays, for the caller.
async fn source_rules(
    state: &AppState,
    current: &CurrentUser,
    source: &RadioSource,
) -> Result<MixRules, ApiError> {
    let given = [
        source.mix.is_some(),
        source.seed.is_some(),
        source.sound.is_some(),
        source.suggested.is_some(),
        source.rules.is_some(),
    ];
    if given.iter().filter(|g| **g).count() != 1 {
        return Err(ApiError::BadRequest(
            "a radio's source is one of mix, seed, sound, suggested or rules".into(),
        ));
    }
    if let Some(id) = source.mix {
        let item = visible_item(state, current, id).await?;
        return item
            .mix_rules
            .map(|rules| rules.0)
            .ok_or(ApiError::NotFound);
    }
    if let Some(id) = source.seed.or(source.sound) {
        let item = visible_item(state, current, id).await?;
        if !matches!(
            item.kind,
            ItemKind::Artist | ItemKind::Album | ItemKind::Track
        ) {
            return Err(ApiError::BadRequest(
                "a radio starts from an artist, an album or a track".into(),
            ));
        }
        return Ok(if source.sound.is_some() {
            MixRules {
                sound: vec![id],
                ..MixRules::default()
            }
        } else {
            MixRules {
                seeds: vec![id],
                ..MixRules::default()
            }
        });
    }
    if let Some(key) = &source.suggested {
        return mix::suggested_rules(key)
            .map(|(_, rules)| rules)
            .ok_or(ApiError::NotFound);
    }
    let rules = source.rules.clone().unwrap_or_default();
    rules.check()?;
    Ok(rules)
}

/// The next tracks of a radio (up to 10), for the caller: at random, weighted by its dial, the same
/// artist kept apart, and none of `exclude` while other tracks match.
#[utoipa::path(operation_id = "radio_next", post, path = "/radio/next", tag = "radio",
    request_body = NextTracks,
    responses((status = 200, body = Vec<Playable>), (status = 400, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem)))]
pub async fn next(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiJson(body): ApiJson<NextTracks>,
) -> Result<Json<Vec<Playable>>, ApiError> {
    let rules = source_rules(&state, &current, &body.source).await?;
    let exclude = mix::trim_exclude(&body.exclude);
    Ok(Json(
        mix::next_tracks(&state, &current, &rules, &exclude).await?,
    ))
}

/// Ready-made radios for the caller ("Made for you"), from what they play.
#[utoipa::path(operation_id = "suggested_radios", get, path = "/radio/suggested", tag = "radio",
    responses((status = 200, body = Vec<SuggestedRadio>)))]
pub async fn suggested(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<SuggestedRadio>>, ApiError> {
    Ok(Json(mix::suggested(&state, &current).await?))
}

/// The genres of the caller's music (a track's, else its album's or artist's), commonest first:
/// what a radio can be made of.
#[utoipa::path(operation_id = "radio_genres", get, path = "/radio/genres", tag = "radio",
    responses((status = 200, body = Vec<String>)))]
pub async fn genres(
    State(state): State<AppState>,
    current: CurrentUser,
) -> Result<Json<Vec<String>>, ApiError> {
    Ok(Json(mix::music_genres(&state, &current, false, 500).await?))
}

/// A radio to make: its name and rules.
#[derive(Debug, Deserialize, ToSchema)]
pub struct NewMix {
    pub name: String,
    pub rules: MixRules,
}

/// Changes to a radio; fields left out keep their value.
#[derive(Debug, Deserialize, ToSchema)]
pub struct MixChange {
    pub name: Option<String>,
    pub rules: Option<MixRules>,
}

/// Composes the radio's mosaic poster (the albums it plays for `current`), or removes it.
async fn set_mosaic(
    state: &AppState,
    current: &CurrentUser,
    id: i64,
    rules: &MixRules,
) -> Result<(), ApiError> {
    let poster = mix::mosaic(state, current, rules).await?;
    store_logo(state, id, poster.map(|jpeg| (jpeg, "jpg".into()))).await
}

/// Makes a radio in a radio library (owners and admins), with its mosaic poster.
#[utoipa::path(operation_id = "add_mix", post, path = "/libraries/{id}/mixes", tag = "radio",
    params(("id" = i64, Path, description = "Radio library id")),
    request_body = NewMix,
    responses((status = 201, body = Item), (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn add_mix(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(library_id): ApiPath<i64>,
    ApiJson(body): ApiJson<NewMix>,
) -> Result<(StatusCode, Json<Item>), ApiError> {
    if library::visible_library(&state, &current, library_id)
        .await?
        .kind
        != LibraryKind::Radio
    {
        return Err(ApiError::BadRequest("radios go in a radio library".into()));
    }
    let name = check_mix_name(&body.name)?;
    body.rules.check()?;
    let mut tx = crate::db::begin_write(&state.db).await?;
    let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, genres, metadata_status,
             details_status, added_at)
         VALUES (?, 'mix', ?, ?, ?, ?, 'none', 'none', {NOW}) RETURNING id"
    )))
    .bind(library_id)
    .bind(&name)
    .bind(library::parse::sort_title(&name))
    .bind(format!("mix:{}", uuid::Uuid::new_v4()))
    .bind(sqlx::types::Json(&body.rules.genres))
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query("INSERT INTO mixes (item_id, rules) VALUES (?, ?)")
        .bind(id)
        .bind(sqlx::types::Json(&body.rules))
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    set_mosaic(&state, &current, id, &body.rules).await?;
    Ok((
        StatusCode::CREATED,
        Json(visible_item(&state, &current, id).await?),
    ))
}

fn check_mix_name(name: &str) -> Result<String, ApiError> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > MAX_NAME {
        return Err(ApiError::BadRequest(format!(
            "a radio's name has 1 to {MAX_NAME} characters"
        )));
    }
    Ok(name.to_owned())
}

/// A radio the caller (an admin) may change; 404 otherwise.
async fn mix_item(state: &AppState, current: &CurrentUser, id: i64) -> Result<(), ApiError> {
    let library_id: i64 =
        sqlx::query_scalar("SELECT library_id FROM items WHERE id = ? AND kind = 'mix'")
            .bind(id)
            .fetch_optional(&state.db)
            .await?
            .ok_or(ApiError::NotFound)?;
    library::visible_library(state, current, library_id).await?;
    Ok(())
}

/// Changes a radio's name or rules (owners and admins); new rules compose its poster again.
#[utoipa::path(operation_id = "update_mix", patch, path = "/mixes/{id}", tag = "radio",
    params(("id" = i64, Path, description = "Radio (item) id")),
    request_body = MixChange,
    responses((status = 200, body = Item), (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem), (status = 404, body = crate::error::Problem)))]
pub async fn update_mix(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<MixChange>,
) -> Result<Json<Item>, ApiError> {
    mix_item(&state, &current, id).await?;
    let name = body.name.as_deref().map(check_mix_name).transpose()?;
    if let Some(rules) = &body.rules {
        rules.check()?;
    }
    let mut tx = crate::db::begin_write(&state.db).await?;
    if let Some(name) = &name {
        sqlx::query("UPDATE items SET title = ?, sort_title = ? WHERE id = ?")
            .bind(name)
            .bind(library::parse::sort_title(name))
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    if let Some(rules) = &body.rules {
        sqlx::query("UPDATE items SET genres = ? WHERE id = ?")
            .bind(sqlx::types::Json(&rules.genres))
            .bind(id)
            .execute(&mut *tx)
            .await?;
        sqlx::query("UPDATE mixes SET rules = ? WHERE item_id = ?")
            .bind(sqlx::types::Json(rules))
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    if let Some(rules) = &body.rules {
        set_mosaic(&state, &current, id, rules).await?;
    }
    Ok(Json(visible_item(&state, &current, id).await?))
}

/// Removes a radio (owners and admins).
#[utoipa::path(operation_id = "delete_mix", delete, path = "/mixes/{id}", tag = "radio",
    params(("id" = i64, Path, description = "Radio (item) id")),
    responses((status = 204), (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem)))]
pub async fn delete_mix(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
) -> Result<StatusCode, ApiError> {
    mix_item(&state, &current, id).await?;
    sqlx::query("DELETE FROM items WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await?;
    let _ = tokio::fs::remove_dir_all(state.metadata.images_dir.join(id.to_string())).await;
    Ok(StatusCode::NO_CONTENT)
}
