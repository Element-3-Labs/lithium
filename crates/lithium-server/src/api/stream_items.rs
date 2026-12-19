//! Playing a streaming library's title: a release found on the indexers is streamed through the
//! torrent engine, fetching only the file played, into the usual playback.

use std::path::PathBuf;
use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use serde_json::json;
use tracing::{info, warn};

use crate::AppState;
use crate::acquire::availability::{self, Kept};
use crate::acquire::budget::Origin;
use crate::acquire::release;
use crate::acquire::torrents::{AddError, NewDownload, StreamError, TorrentFile};
use crate::api::stream::{PlaybackSession, session_response, starting};
use crate::auth::Admin;
use crate::auth::{CurrentUser, NOW};
use crate::error::{ApiError, ApiJson, ApiPath};
use crate::library::ItemKind;
use crate::playback::decide::{self, PlaybackRequest};

/// How long one release gets to give its file list and first bytes before the next is tried.
const ATTEMPT: Duration = Duration::from_secs(60);
/// Releases tried at most.
const RELEASES: usize = 3;
/// A kept release older than this is searched again first.
const FRESH: Duration = Duration::from_secs(24 * 3600);

/// The movie or episode to play, with the title its availability is kept on.
struct Target {
    item_id: i64,
    /// The movie, or the episode's show.
    title_id: i64,
    /// An episode's season and number.
    episode: Option<(i64, i64)>,
}

async fn target(state: &AppState, current: &CurrentUser, id: i64) -> Result<Target, ApiError> {
    let item = crate::api::items::visible_item(state, current, id).await?;
    let streaming = crate::acquire::catalog::is_streaming(&state.db, id).await?;
    if !streaming || !matches!(item.kind, ItemKind::Movie | ItemKind::Episode) {
        return Err(ApiError::BadRequest(
            "only a streaming library's movies and episodes stream".into(),
        ));
    }
    if item.kind == ItemKind::Movie {
        return Ok(Target {
            item_id: id,
            title_id: id,
            episode: None,
        });
    }
    let (show, season): (i64, Option<i64>) =
        sqlx::query_as("SELECT s.parent_id, s.index_number FROM items s WHERE s.id = ?")
            .bind(item.parent_id)
            .fetch_one(&state.db)
            .await?;
    let (Some(season), Some(number)) = (season, item.index_number) else {
        return Err(ApiError::BadRequest("this episode has no number".into()));
    };
    Ok(Target {
        item_id: id,
        title_id: show,
        episode: Some((season, number)),
    })
}

/// Tells watching clients how starting a stream goes.
fn progress(state: &AppState, item_id: i64, step: &str, detail: serde_json::Value) {
    let mut data = json!({ "item_id": item_id, "state": step });
    if let (Some(data), Some(detail)) = (data.as_object_mut(), detail.as_object()) {
        data.extend(detail.clone());
    }
    state.events.publish("item.stream", data);
}

/// The languages `current` plays title `title_id` in (their choice in its library), their own
/// first (audio, then spoken language); empty: any.
async fn languages_for(
    state: &AppState,
    current: &CurrentUser,
    title_id: i64,
) -> Result<Vec<String>, ApiError> {
    let chosen: Option<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {} FROM items i WHERE i.id = ?",
        crate::library::chosen_languages("i.library_id", current)
    )))
    .bind(title_id)
    .fetch_optional(&state.db)
    .await?
    .flatten();
    let mut languages: Vec<String> = chosen
        .and_then(|json| serde_json::from_str(&json).ok())
        .unwrap_or_default();
    let own = [&current.user.audio_language, &current.user.spoken_language];
    languages.sort_by_key(|l| {
        own.iter()
            .position(|o| o.as_deref() == Some(l.as_str()))
            .unwrap_or(own.len())
    });
    Ok(languages)
}

/// Releases in the person's `languages` order, first languages first (MULTi: first); the order
/// within a language is kept.
fn by_language(releases: &mut [Kept], languages: &[String]) {
    releases.sort_by_key(|k| {
        crate::acquire::decide::audio_languages(&k.release.info)
            .iter()
            .filter_map(|l| {
                if *l == "mul" {
                    Some(0)
                } else {
                    languages.iter().position(|w| w == l)
                }
            })
            .min()
            .unwrap_or(languages.len())
    });
}

/// The kept release, when recent, else nothing (to search).
async fn kept(state: &AppState, target: &Target) -> Result<Option<Kept>, ApiError> {
    if target.episode.is_some() {
        // A show's kept release is one of its episodes or seasons, not necessarily this one.
        return Ok(None);
    }
    #[derive(sqlx::FromRow)]
    struct Row {
        release_title: String,
        download: String,
        info_hash: Option<String>,
        size: Option<i64>,
        seeders: Option<i64>,
        indexer_id: Option<i64>,
        quality: String,
        /// Seconds since it was checked.
        age: f64,
    }
    let row: Option<Row> = sqlx::query_as(
        "SELECT release_title, download, info_hash, size, seeders, indexer_id, quality,
                (julianday('now') - julianday(checked_at)) * 86400 AS age
         FROM availability WHERE item_id = ? AND state = 'available' AND download IS NOT NULL",
    )
    .bind(target.title_id)
    .fetch_optional(&state.db)
    .await?;
    let Some(row) = row.filter(|r| r.age <= FRESH.as_secs_f64()) else {
        return Ok(None);
    };
    let Row {
        release_title: title,
        download,
        info_hash,
        size,
        seeders,
        indexer_id,
        quality,
        ..
    } = row;
    Ok(Some(Kept {
        release: crate::acquire::indexer::Release {
            indexer_id: indexer_id.unwrap_or_default(),
            indexer: String::new(),
            protocol: "torrent".into(),
            info: release::parse(&title),
            title,
            guid: String::new(),
            download: Some(download),
            info_hash,
            size,
            seeders,
            peers: None,
            published: None,
            priority: 25,
            imdb_id: None,
            tvdb_id: None,
        },
        quality,
    }))
}

/// The download streaming `kept`: the one already holding that torrent, or a new one.
async fn download_for(state: &AppState, target: &Target, kept: &Kept) -> anyhow::Result<i64> {
    if let Some(hash) = &kept.release.info_hash
        && let Some(id) = state.torrents.id_of(hash).await?
    {
        return Ok(id);
    }
    let link = kept
        .release
        .download
        .clone()
        .ok_or_else(|| anyhow::anyhow!("the release has no link"))?;
    let (source, torrent) =
        crate::acquire::cardigann::grab_link(&state.db, Some(kept.release.indexer_id), &link)
            .await
            .map_err(|e| anyhow::anyhow!("{e}"))?;
    let added = state
        .torrents
        .add(NewDownload {
            source: source.clone(),
            torrent: torrent.clone(),
            release_title: Some(kept.release.title.clone()),
            indexer_id: (kept.release.indexer_id > 0).then_some(kept.release.indexer_id),
            size: kept.release.size,
            guid: (!kept.release.guid.is_empty()).then(|| kept.release.guid.clone()),
            target: None,
            stream_for: Some(target.title_id),
        })
        .await;
    match added {
        Ok(download) => Ok(download.id),
        // Added meanwhile (another viewer): that one.
        Err(AddError::Duplicate) => {
            let hash = match &torrent {
                Some(bytes) => librqbit::torrent_from_bytes(bytes)?.info_hash.as_string(),
                None => librqbit::Magnet::parse(&source)?
                    .as_id20()
                    .ok_or_else(|| anyhow::anyhow!("no hash"))?
                    .as_string(),
            };
            state
                .torrents
                .id_of(&hash)
                .await?
                .ok_or_else(|| anyhow::anyhow!("the download vanished"))
        }
        Err(e) => Err(anyhow::anyhow!("{e}")),
    }
}

/// The file to play: a movie's largest video, or the video holding the episode.
fn pick(files: &[TorrentFile], episode: Option<(i64, i64)>) -> Option<usize> {
    let videos = files.iter().filter(|f| f.video);
    match episode {
        None => videos.max_by_key(|f| f.size).map(|f| f.index),
        Some((season, number)) => videos
            .filter(|f| {
                let name = f.name.rsplit(['/', '\\']).next().unwrap_or(&f.name);
                let info = release::parse(name);
                info.season == Some(season) && info.episodes.contains(&number)
            })
            .max_by_key(|f| f.size)
            .map(|f| f.index),
    }
}

/// The download holding `kept`, once its files are known (by `deadline`).
async fn fetched(
    state: &AppState,
    target: &Target,
    kept: &Kept,
    deadline: Instant,
) -> Result<(i64, Vec<TorrentFile>), String> {
    let download = download_for(state, target, kept)
        .await
        .map_err(|e| format!("the release couldn't be fetched: {e:#}"))?;
    loop {
        match state.torrents.torrent_files(download).await {
            Ok(files) => return Ok((download, files)),
            Err(StreamError::NotReady) if Instant::now() < deadline => {
                tokio::time::sleep(Duration::from_millis(500)).await;
            }
            Err(StreamError::NotReady) => return Err("no peers answered in time".into()),
            Err(e) => return Err(e.to_string()),
        }
    }
}

/// One release, tried until it plays or `deadline`: its files, the file, its first bytes.
async fn attempt(
    state: &AppState,
    current: &CurrentUser,
    target: &Target,
    kept: &Kept,
    request: &PlaybackRequest,
    deadline: Instant,
) -> Result<Json<PlaybackSession>, String> {
    progress(
        state,
        target.item_id,
        "connecting",
        json!({ "release": kept.release.title }),
    );
    let (download, files) = fetched(state, target, kept, deadline).await?;
    let Some(file) = pick(&files, target.episode) else {
        return Err("the release doesn't hold this title's video".into());
    };
    progress(state, target.item_id, "buffering", json!({}));
    let (url, chosen) = state
        .torrents
        .prepare_stream(download, Some(file))
        .await
        .map_err(|e| e.to_string())?;
    let input = PathBuf::from(&url);
    let mut info = loop {
        match crate::media::probe(&state.ffprobe, &input).await {
            Ok(info) => break info,
            Err(crate::media::ProbeError::NotInstalled(_)) => {
                return Err("ffprobe is not available on the server".into());
            }
            Err(_) if Instant::now() < deadline => tokio::time::sleep(Duration::from_secs(1)).await,
            Err(_) => return Err("the start of the video didn't arrive in time".into()),
        }
    };
    // The stream URL has no extension; the container comes from the file's name.
    info.container = crate::media::container(std::path::Path::new(&chosen.name));
    let decision =
        decide::decide(&info, request).map_err(|message| format!("unplayable: {message}"))?;
    let start = request
        .start
        .unwrap_or(0.0)
        .clamp(0.0, info.duration.unwrap_or(f64::MAX).max(0.0));
    // Negative ids keep download sessions apart from library files.
    let session = state
        .transcoder
        .start(
            (current.user.id, current.session_id),
            -download,
            &input,
            &url,
            &decision,
            start,
        )
        .await
        .map_err(|e| starting(e).to_string())?;
    let _ = sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE downloads SET last_played_at = {NOW} WHERE id = ?"
    )))
    .bind(download)
    .execute(&state.db)
    .await;
    Ok(Json(session_response(
        &session,
        decision,
        &info,
        start,
        &[],
    )))
}

/// Plays a streaming library's movie or episode: its kept release (or the best one found now)
/// through the torrent engine, the next release when one doesn't start. Publishes `item.stream`
/// events while it starts.
#[utoipa::path(
    post,
    path = "/items/{id}/playback",
    operation_id = "play_item",
    tag = "playback",
    params(("id" = i64, Path, description = "Movie or episode id")),
    request_body = PlaybackRequest,
    responses(
        (status = 200, body = PlaybackSession),
        (status = 400, description = "Not a streaming library's movie or episode", body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
        (status = 503, description = "No release could be played", body = crate::error::Problem),
    )
)]
pub async fn play(
    State(state): State<AppState>,
    current: CurrentUser,
    ApiPath(id): ApiPath<i64>,
    ApiJson(mut request): ApiJson<PlaybackRequest>,
) -> Result<Json<PlaybackSession>, ApiError> {
    request.preferred_audio_language = current.user.audio_language.clone();
    let target = target(&state, &current, id).await?;
    progress(&state, id, "searching", json!({}));
    let languages = languages_for(&state, &current, target.title_id).await?;
    // The kept release, when it's in one of the person's languages.
    let mut releases: Vec<Kept> = kept(&state, &target)
        .await?
        .into_iter()
        .filter(|k| crate::acquire::decide::speaks(&k.release.info, &languages))
        .collect();
    let mut searched = false;
    let mut tried: Vec<String> = Vec::new();
    let mut reason = String::from("no release was found");
    while tried.len() < RELEASES {
        let Some(next) = releases
            .iter()
            .position(|k| !tried.contains(&k.release.title))
            .map(|i| releases.remove(i))
        else {
            if searched {
                break;
            }
            searched = true;
            let Some(title) = availability::title(&state, target.title_id).await? else {
                break;
            };
            releases =
                availability::accepted(&state, &title, target.episode, Origin::Direct, &languages)
                    .await?;
            by_language(&mut releases, &languages);
            continue;
        };
        tried.push(next.release.title.clone());
        match attempt(
            &state,
            &current,
            &target,
            &next,
            &request,
            Instant::now() + ATTEMPT,
        )
        .await
        {
            Ok(session) => {
                info!(item_id = id, release = next.release.title, "streaming");
                progress(&state, id, "playing", json!({}));
                return Ok(session);
            }
            Err(why) => {
                warn!(
                    item_id = id,
                    release = next.release.title,
                    why,
                    "release didn't play"
                );
                reason = why;
            }
        }
    }
    progress(&state, id, "failed", json!({ "reason": reason }));
    Err(ApiError::Rejected(
        StatusCode::SERVICE_UNAVAILABLE,
        format!(
            "This title can’t be streamed right now: {}.",
            reason.trim_end_matches('.')
        ),
    ))
}

/// What to keep of a streamed title.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum KeepScope {
    /// The movie, or the episode.
    Item,
    /// The episode's whole season.
    Season,
}

#[derive(Debug, serde::Deserialize, utoipa::ToSchema)]
pub struct Keep {
    /// The folder library (of the same kind) it is imported into.
    pub library_id: i64,
    /// `item` (default) or, for an episode, `season`.
    pub scope: Option<KeepScope>,
}

/// Keeps a streamed movie, episode or season (admins): its release is fetched in full and
/// imported into a folder library when done, as a finished download is. The streaming library
/// keeps the title.
#[utoipa::path(
    post,
    path = "/items/{id}/keep",
    operation_id = "keep_item",
    tag = "playback",
    params(("id" = i64, Path, description = "Movie or episode id")),
    request_body = Keep,
    responses(
        (status = 200, body = crate::acquire::torrents::Download),
        (status = 400, body = crate::error::Problem),
        (status = 403, body = crate::error::Problem),
        (status = 404, body = crate::error::Problem),
        (status = 503, description = "No release could be fetched", body = crate::error::Problem),
    )
)]
pub async fn keep(
    State(state): State<AppState>,
    Admin(current): Admin,
    ApiPath(id): ApiPath<i64>,
    ApiJson(body): ApiJson<Keep>,
) -> Result<Json<crate::acquire::torrents::Download>, ApiError> {
    let target = target(&state, &current, id).await?;
    let season = body.scope == Some(KeepScope::Season);
    if season && target.episode.is_none() {
        return Err(ApiError::BadRequest(
            "only an episode's season can be kept".into(),
        ));
    }
    let library = crate::library::visible_library(&state, &current, body.library_id).await?;
    if library.source != crate::library::LibrarySource::Folders {
        return Err(ApiError::BadRequest(
            "keep a copy in a library with folders".into(),
        ));
    }
    let (kind, provider_id): (ItemKind, Option<String>) =
        sqlx::query_as("SELECT kind, provider_id FROM items WHERE id = ?")
            .bind(target.title_id)
            .fetch_one(&state.db)
            .await?;
    let provider_id =
        provider_id.ok_or_else(|| ApiError::BadRequest("the title isn't matched yet".into()))?;
    let kind = if kind == ItemKind::Movie {
        "movie"
    } else {
        "show"
    };
    // Checks the library's kind too.
    let wanted = crate::api::wanted::ensure_entry(&state, kind, &provider_id, library.id).await?;

    // A season pack for a season; the movie or episode's own release otherwise.
    let wanted_episode = match (season, target.episode) {
        (true, Some((s, _))) => Some((s, 0)),
        (_, episode) => episode,
    };
    // The kept release first (it may already be downloaded), then what the indexers have now.
    let mut releases: Vec<Kept> = if season {
        Vec::new()
    } else {
        kept(&state, &target).await?.into_iter().collect()
    };
    let Some(title) = availability::title(&state, target.title_id).await? else {
        return Err(ApiError::NotFound);
    };
    for found in availability::accepted(&state, &title, wanted_episode, Origin::Direct, &[]).await?
    {
        if !releases
            .iter()
            .any(|k| k.release.title == found.release.title)
        {
            releases.push(found);
        }
    }
    let mut reason = String::from("no release was found");
    for candidate in releases.iter().take(RELEASES) {
        let (download, files) =
            match fetched(&state, &target, candidate, Instant::now() + ATTEMPT).await {
                Ok(found) => found,
                Err(why) => {
                    reason = why;
                    continue;
                }
            };
        let chosen: Vec<usize> = match (season, target.episode) {
            (true, Some((s, _))) => files
                .iter()
                .filter(|f| {
                    f.video
                        && release::parse(f.name.rsplit(['/', '\\']).next().unwrap_or(&f.name))
                            .season
                            == Some(s)
                })
                .map(|f| f.index)
                .collect(),
            _ => pick(&files, target.episode).into_iter().collect(),
        };
        if chosen.is_empty() {
            reason = "the release doesn't hold it".into();
            continue;
        }
        state.torrents.select_files(download, &chosen).await?;
        let (episodes, season_number) = match (season, target.episode) {
            (false, Some((s, e))) => (Some(sqlx::types::Json(vec![e])), Some(s)),
            (true, Some((s, _))) => (None, Some(s)),
            _ => (None, None),
        };
        let (completed, stopped): (Option<String>, bool) = sqlx::query_as(
            "UPDATE downloads SET purpose = 'download', wanted_id = ?, library_id = ?, season = ?, episodes = ?,
                import_error = NULL WHERE id = ? RETURNING completed_at, state IN ('paused', 'completed', 'queued')",
        )
        .bind(wanted)
        .bind(library.id)
        .bind(season_number)
        .bind(episodes)
        .bind(download)
        .fetch_one(&state.db)
        .await?;
        // A stream that is still running carries on as is.
        if stopped {
            state.torrents.resume_download(download).await?;
        }
        if completed.is_some() {
            state
                .monitor
                .request(&state, crate::acquire::monitor::Job::Import(download));
        }
        info!(item_id = id, library = library.id, "kept a copy");
        return state
            .torrents
            .get(download)
            .await?
            .map(Json)
            .ok_or(ApiError::NotFound);
    }
    Err(ApiError::Rejected(
        StatusCode::SERVICE_UNAVAILABLE,
        format!(
            "Nothing could be fetched to keep: {}.",
            reason.trim_end_matches('.')
        ),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(index: usize, name: &str, size: u64) -> TorrentFile {
        TorrentFile {
            index,
            name: name.into(),
            size,
            video: crate::acquire::streaming::is_video(name, size),
            audio: crate::acquire::streaming::is_audio(name, size),
        }
    }

    #[test]
    fn picks_the_movie_or_the_episode() {
        let movie = [
            file(0, "Film/Film.2024.1080p.mkv", 4_000_000_000),
            file(1, "Film/Sample/film-sample.mkv", 40_000_000),
            file(2, "Film/Film.2024.nfo", 2_000),
        ];
        assert_eq!(pick(&movie, None), Some(0));
        let pack = [
            file(0, "Show.S02/Show.S02E01.1080p.mkv", 1_500_000_000),
            file(1, "Show.S02/Show.S02E02.1080p.mkv", 1_500_000_000),
            file(2, "Show.S02/Show.S02E03.1080p.mkv", 1_500_000_000),
        ];
        assert_eq!(pick(&pack, Some((2, 2))), Some(1));
        assert_eq!(pick(&pack, Some((2, 9))), None);
        assert_eq!(pick(&pack, Some((1, 2))), None);
    }

    fn release(title: &str) -> crate::acquire::indexer::Release {
        crate::acquire::indexer::Release {
            indexer_id: 1,
            indexer: String::new(),
            protocol: "torrent".into(),
            title: title.into(),
            guid: title.into(),
            download: None,
            info_hash: None,
            size: None,
            seeders: None,
            peers: None,
            published: None,
            priority: 25,
            imdb_id: None,
            tvdb_id: None,
            info: release::parse(title),
        }
    }

    #[test]
    fn an_indexer_names_its_untagged_releases_and_keeps_its_languages() {
        let found = || {
            vec![
                release("Heat.1995.1080p.BluRay.x264-A"),
                release("Heat.1995.VOSTFR.1080p.BluRay.x264-B"),
                release("Heat.1995.MULTi.1080p.BluRay.x264-C"),
                release("Heat.1995.German.1080p.BluRay.x264-D"),
            ]
        };
        let languages =
            |kept: Vec<crate::acquire::indexer::Release>| -> Vec<(String, Vec<String>)> {
                kept.into_iter()
                    .map(|r| (r.title[r.title.len() - 1..].to_owned(), r.info.languages))
                    .collect()
            };
        // Untagged: French; subtitled (original audio) and tagged ones keep theirs.
        let all = languages(crate::api::indexers::in_languages(
            found(),
            Some("fre"),
            &[],
        ));
        assert_eq!(all[0], ("A".to_owned(), vec!["fre".to_owned()]));
        assert!(all[1].1.is_empty());
        // Keeping French: the untagged (now French) and MULTi ones stay.
        let kept = crate::api::indexers::in_languages(found(), Some("fre"), &["fre".into()]);
        assert_eq!(
            kept.iter()
                .map(|r| &r.title[r.title.len() - 1..])
                .collect::<Vec<_>>(),
            ["A", "C"]
        );
        // No default: untagged counts as English, and isn't kept for French.
        assert_eq!(
            crate::api::indexers::in_languages(found(), None, &["fre".into()]).len(),
            1
        );
    }

    #[test]
    fn releases_come_in_the_persons_language_order() {
        let kept = |title: &str| Kept {
            release: release(title),
            quality: String::new(),
        };
        let mut releases = vec![
            kept("Heat.1995.1080p.BluRay.x264-ENGLISH"),
            kept("Heat.1995.French.720p.BluRay.x264-FRENCH"),
            kept("Heat.1995.MULTi.720p.BluRay.x264-MULTI"),
        ];
        by_language(&mut releases, &["fre".into(), "eng".into()]);
        let order: Vec<&str> = releases
            .iter()
            .map(|k| k.release.title.rsplit('-').next().unwrap())
            .collect();
        assert_eq!(order, ["FRENCH", "MULTI", "ENGLISH"]);
    }
}
