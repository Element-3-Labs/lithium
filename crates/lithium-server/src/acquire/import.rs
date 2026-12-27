//! Importing finished downloads into libraries.
//!
//! Files are hard-linked (same disk) or copied; the downloaded source is only ever read, so seeding
//! goes on. Lithium never overwrites a file, and only removes files it imported itself, unchanged.

use std::collections::{BTreeSet, HashMap};
use std::path::{Component, Path, PathBuf};

use anyhow::{Context, Result, anyhow, bail};
use sqlx::SqlitePool;
use sqlx::types::Json as DbJson;
use tracing::{info, warn};

use super::monitor::{self, Wanted};
use super::naming::{self, Naming, sanitize};
use super::{quality, release, torrents};
use crate::AppState;
use crate::auth::NOW;
use crate::library::{ItemKind, LibraryKind, parse};
use crate::share::{self, Meta, Shares};

pub const SUBTITLE_EXTENSIONS: &[&str] = &["srt", "ass", "ssa", "sub", "vtt"];
/// Album artwork that comes along with the tracks.
pub const COVER_NAMES: &[&str] = &["cover", "folder", "front"];
pub const COVER_EXTENSIONS: &[&str] = &["jpg", "jpeg", "png"];

/// Finished downloads for a wanted entry that are neither imported nor failed to import.
pub async fn pending(db: &SqlitePool) -> Result<Vec<i64>> {
    Ok(sqlx::query_scalar(
        "SELECT id FROM downloads WHERE wanted_id IS NOT NULL AND completed_at IS NOT NULL
         AND imported_at IS NULL AND import_error IS NULL ORDER BY id",
    )
    .fetch_all(db)
    .await?)
}

/// Downloads done sharing and in a library whose copy in the downloads folder is still there.
pub async fn shared(db: &SqlitePool) -> Result<Vec<i64>> {
    Ok(sqlx::query_scalar(
        "SELECT id FROM downloads WHERE state = 'completed' AND imported_at IS NOT NULL
         AND import_error IS NULL AND files_removed_at IS NULL AND coalesce(purpose, '') != 'stream'
         ORDER BY id",
    )
    .fetch_all(db)
    .await?)
}

/// Deletes a download's copy in the downloads folder once it's done sharing and in a library,
/// which keeps its own (a hard link or a copy). Only when every file imported from it is still
/// there. Returns whether it was deleted.
pub async fn remove_download_copy(state: &AppState, download_id: i64) -> Result<bool> {
    if !shared(&state.db).await?.contains(&download_id) {
        return Ok(false);
    }
    let paths: Vec<String> =
        sqlx::query_scalar("SELECT path FROM imported_files WHERE download_id = ?")
            .bind(download_id)
            .fetch_all(&state.db)
            .await?;
    if paths.is_empty() {
        return Ok(false);
    }
    for path in &paths {
        if !state.shares.exists(path).await {
            return Ok(false);
        }
    }
    state.torrents.delete_files(download_id, &paths).await
}

/// The leftovers in the downloads folder (see `Engine::leftovers`): first those that are a file
/// Lithium imported into a library (the same file, or the same bytes on a local disk), then the
/// others.
pub async fn leftovers(state: &AppState) -> Result<(Vec<(PathBuf, u64)>, Vec<(PathBuf, u64)>)> {
    let Some(all) = state.torrents.leftovers().await? else {
        return Ok((Vec::new(), Vec::new()));
    };
    let imported: Vec<(String, i64)> = sqlx::query_as("SELECT path, size FROM imported_files")
        .fetch_all(&state.db)
        .await?;
    let mut by_size: std::collections::HashMap<u64, Vec<PathBuf>> = Default::default();
    for (path, size) in imported {
        by_size
            .entry(size.max(0) as u64)
            .or_default()
            .push(PathBuf::from(path));
    }
    // shortcut: library files on network shares aren't compared (it would read them over the
    // network); their leftovers go to the review list.
    Ok(tokio::task::spawn_blocking(move || {
        all.into_iter().partition(|(path, size)| {
            by_size
                .get(size)
                .is_some_and(|candidates| candidates.iter().any(|c| same_file(path, c)))
        })
    })
    .await?)
}

/// Deletes the leftovers that are in a library. Returns how many.
pub async fn clean_leftovers(state: &AppState) -> Result<usize> {
    let (in_library, _) = leftovers(state).await?;
    let paths: Vec<PathBuf> = in_library.into_iter().map(|(p, _)| p).collect();
    Ok(state.torrents.delete_leftovers(&paths).await?.0)
}

/// Whether `a` and `b` (two paths) hold the same file: one file under two names (a hard link),
/// or the same bytes.
fn same_file(a: &Path, b: &Path) -> bool {
    use std::io::Read;
    let (Ok(ma), Ok(mb)) = (std::fs::metadata(a), std::fs::metadata(b)) else {
        return false;
    };
    if a == b || ma.len() != mb.len() || !mb.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if ma.dev() == mb.dev() && ma.ino() == mb.ino() {
            return true;
        }
    }
    let (Ok(mut fa), Ok(mut fb)) = (std::fs::File::open(a), std::fs::File::open(b)) else {
        return false;
    };
    let (mut ba, mut bb) = (vec![0u8; 1 << 20], vec![0u8; 1 << 20]);
    loop {
        let Ok(na) = fa.read(&mut ba) else {
            return false;
        };
        // Same size: `b` ends there too.
        if na == 0 {
            return true;
        }
        if fb.read_exact(&mut bb[..na]).is_err() || ba[..na] != bb[..na] {
            return false;
        }
    }
}

/// Imports a download and records the outcome on it. A download with no destination isn't imported
/// (nothing is recorded: it waits for one), nor is a stream (a streaming library's cache) until
/// someone keeps a copy of it.
pub async fn import(state: &AppState, download_id: i64) -> Result<()> {
    let skip: bool = sqlx::query_scalar(
        "SELECT purpose = 'stream' OR wanted_id IS NULL FROM downloads WHERE id = ?",
    )
    .bind(download_id)
    .fetch_optional(&state.db)
    .await?
    .unwrap_or(true);
    if skip {
        return Ok(());
    }
    let result = run(state, download_id).await;
    let error = result.as_ref().err().map(|e| format!("{e:#}"));
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE downloads SET imported_at = CASE WHEN ?1 IS NULL THEN {NOW} END, import_error = ?1 WHERE id = ?2"
    )))
    .bind(&error)
    .bind(download_id)
    .execute(&state.db)
    .await?;
    if error.is_none() {
        // Before its wanted entry can be finished and gone.
        crate::notify::sources::downloaded(state, download_id).await?;
    }
    let wanted_id: Option<i64> = sqlx::query_scalar("SELECT wanted_id FROM downloads WHERE id = ?")
        .bind(download_id)
        .fetch_optional(&state.db)
        .await?
        .flatten();
    state.events.publish(
        "download.imported",
        serde_json::json!({ "id": download_id, "error": error }),
    );
    if let Some(id) = wanted_id
        && !super::monitor::finish_if_done(state, id).await?
    {
        state
            .events
            .publish("wanted.changed", serde_json::json!({ "id": id }));
    }
    match error {
        Some(e) => warn!(download = download_id, error = e, "import failed"),
        None => info!(download = download_id, "imported"),
    }
    Ok(())
}

#[derive(sqlx::FromRow)]
struct DownloadRow {
    wanted_id: Option<i64>,
    season: Option<i64>,
    episodes: Option<DbJson<Vec<i64>>>,
    completed_at: Option<String>,
    library_id: Option<i64>,
    /// The release's name, else the torrent's.
    release: String,
}

#[derive(sqlx::FromRow)]
struct LibraryRow {
    kind: LibraryKind,
    replace_upgrades: bool,
    /// None: the server's templates.
    movie_template: Option<String>,
    episode_template: Option<String>,
}

impl LibraryRow {
    /// The template naming a title of `kind` (movie, show or album): the library's own, else the server's.
    fn template<'a>(&'a self, settings: &'a torrents::DownloadSettings, kind: &str) -> &'a str {
        match kind {
            "album" => &settings.track_template,
            "movie" => self
                .movie_template
                .as_deref()
                .unwrap_or(&settings.movie_template),
            _ => self
                .episode_template
                .as_deref()
                .unwrap_or(&settings.episode_template),
        }
    }
}

/// A title whose files are named and placed in a library: a wanted one, or one copied from a
/// linked server.
pub struct Title {
    /// `movie`, `show` or `album`.
    pub kind: String,
    pub title: String,
    pub year: Option<i64>,
    /// Albums: the artist.
    pub artist: Option<String>,
    pub ids: std::collections::BTreeMap<String, String>,
    /// The files it has in the library: path, library folder, season.
    pub existing: Vec<(String, String, Option<i64>)>,
}

/// The folder and the name (without extension) the library's naming gives `title`'s file `video`.
/// `episode`: its season, number and title. `position`: a track's number when nothing else says.
#[allow(clippy::type_complexity)]
pub async fn name_in_library(
    state: &AppState,
    library_id: i64,
    first_folder: &Path,
    title: &Title,
    video: &Path,
    position: i64,
    episode: Option<((i64, i64), Option<String>)>,
) -> Result<(PathBuf, String)> {
    let library: LibraryRow = library_row(&state.db, library_id).await?;
    let settings = torrents::settings(&state.db, &state.data_dir).await?;
    let template = library.template(&settings, &title.kind);
    name_file(
        state,
        template,
        first_folder,
        title,
        video,
        position,
        episode,
    )
    .await
}

async fn library_row(db: &SqlitePool, id: i64) -> Result<LibraryRow> {
    Ok(sqlx::query_as(
        "SELECT kind, replace_upgrades, movie_template, episode_template FROM libraries WHERE id = ?",
    )
    .bind(id)
    .fetch_one(db)
    .await?)
}

#[allow(clippy::type_complexity)]
async fn name_file(
    state: &AppState,
    template: &str,
    first_folder: &Path,
    title: &Title,
    video: &Path,
    position: i64,
    episode: Option<((i64, i64), Option<String>)>,
) -> Result<(PathBuf, String)> {
    let (episode, episode_title) = episode.unzip();
    let in_file = release::parse(parse::stem(video)).episodes;
    let naming = Naming {
        title: title.title.clone(),
        year: title.year,
        season: episode.map(|(s, _)| s),
        episodes: match episode {
            // Every episode in a multi-episode file, starting with the planned one.
            Some((_, e)) if in_file.first() == Some(&e) => in_file,
            Some((_, e)) => vec![e],
            None => Vec::new(),
        },
        episode_title: episode_title.flatten(),
        ids: title.ids.clone(),
        ..Naming::default()
    };
    let naming = if title.kind == "album" {
        let (disc, track, track_title) = track_info(video, position).await;
        Naming {
            artist: title.artist.clone(),
            disc,
            track: Some(track),
            track_title,
            ..naming
        }
    } else {
        naming
    }
    .with_release(parse::stem(video));
    // An album's template without folders still goes in Artist/Album (Year).
    let parts = if title.kind == "album" && !template.contains('/') {
        naming::library_parts(template, &naming, "album")
    } else {
        naming::render(template, &naming)
    };
    let (file, folders) = parts.split_last().context("empty template")?;
    let dir = if template.contains('/') || title.kind == "album" {
        // The template lays out the folders below the library folder.
        let mut dir = title
            .existing
            .first()
            .map_or_else(|| first_folder.to_path_buf(), |(_, root, _)| root.into());
        for part in folders {
            dir = existing_case(&state.shares, &dir, part).await;
        }
        dir
    } else {
        destination(state, title, episode, first_folder).await
    };
    Ok((dir, file.clone()))
}

/// One video (or track) to import, with the episode it is (shows) and the files that go with it:
/// its subtitles, or an album's covers.
#[derive(Debug, PartialEq)]
struct Planned {
    video: PathBuf,
    size: u64,
    episode: Option<(i64, i64)>,
    subtitles: Vec<PathBuf>,
}

async fn run(state: &AppState, download_id: i64) -> Result<()> {
    let download: DownloadRow = sqlx::query_as(
        "SELECT wanted_id, season, episodes, completed_at, library_id, coalesce(release_title, name) AS release FROM downloads WHERE id = ?",
    )
    .bind(download_id)
    .fetch_optional(&state.db)
    .await?
    .context("the download is gone")?;
    if download.completed_at.is_none() {
        bail!("the download hasn't finished");
    }
    let Layout {
        wanted,
        library,
        files,
        ..
    } = layout(state, download_id, &download).await?;
    let mut imported_videos = Vec::new();
    for (planned, dir, stem) in &files {
        let video_name = file_name(&planned.video, stem.as_deref(), &planned.video);
        let video = transfer(
            state,
            &wanted,
            download_id,
            planned,
            &planned.video,
            dir,
            &video_name,
        )
        .await?;
        for subtitle in &planned.subtitles {
            // An album's covers keep their names (cover.jpg); subtitles follow their video's.
            let stem = stem.as_deref().filter(|_| wanted.kind != "album");
            let name = file_name(subtitle, stem, &planned.video);
            transfer(state, &wanted, download_id, planned, subtitle, dir, &name).await?;
        }
        imported_videos.push((planned.episode, video));
    }
    finish(state, &wanted, &library, imported_videos).await
}

/// Where a download's files go: its title, its library, and each media file with the folder and
/// name (without extension; None: its own) it takes there.
struct Layout {
    wanted: Wanted,
    library: LibraryRow,
    folders: Vec<String>,
    files: Vec<(Planned, PathBuf, Option<String>)>,
    /// The torrent's files aren't known yet (a magnet waiting for a peer): `files` are stand-ins
    /// named after the release, or none for an album (then `album_folder`).
    guessed: bool,
    album_folder: Option<PathBuf>,
}

/// Where a download's files go and how they're named, as the import will do it (they don't have
/// to be downloaded yet: an album's track tags are then read from the names only).
async fn layout(state: &AppState, download_id: i64, download: &DownloadRow) -> Result<Layout> {
    let mut wanted = match download.wanted_id {
        Some(id) => monitor::find(&state.db, id).await?,
        None => None,
    }
    .context("the download has no library to go to: choose one")?;
    // The download's own library wins over the wanted entry's.
    if let Some(library) = download.library_id {
        wanted.library_id = library;
    }
    let library = library_row(&state.db, wanted.library_id).await?;
    let folders: Vec<String> =
        sqlx::query_scalar("SELECT path FROM library_folders WHERE library_id = ? ORDER BY id")
            .bind(wanted.library_id)
            .fetch_all(&state.db)
            .await?;
    let first_folder = folders.first().context("the library has no folder")?;

    let title = Title {
        kind: wanted.kind.clone(),
        title: wanted.title.clone(),
        year: wanted.year,
        artist: wanted.artist.clone(),
        ids: ids(&wanted),
        existing: existing(&state.db, &wanted).await?,
    };
    let mut files = state.torrents.files(download_id).await?;
    let guessed = files.is_empty();
    if guessed && download.completed_at.is_some() {
        bail!("the downloaded files can't be found");
    }
    let targeted: BTreeSet<(i64, i64)> = if wanted.kind == "show" {
        let season = download.season.context("the download names no season")?;
        let episodes = download.episodes.clone().map(|e| e.0).unwrap_or_default();
        if episodes.is_empty() {
            sqlx::query_scalar(
                "SELECT episode FROM wanted_episodes WHERE wanted_id = ? AND season = ?",
            )
            .bind(wanted.id)
            .bind(season)
            .fetch_all(&state.db)
            .await?
            .into_iter()
            .map(|e: i64| (season, e))
            .collect()
        } else {
            episodes.into_iter().map(|e| (season, e)).collect()
        }
    } else {
        BTreeSet::new()
    };
    if guessed {
        // A magnet's files are known once a peer sends them: stand-ins named after the release.
        // shortcut: assumes .mkv videos and can't guess an album's tracks.
        const SIZE: u64 = 2 << 30;
        files = match wanted.kind.as_str() {
            "album" => {
                let folder = destination(state, &title, None, Path::new(first_folder)).await;
                return Ok(Layout {
                    wanted,
                    library,
                    folders,
                    files: vec![],
                    guessed,
                    album_folder: Some(folder),
                });
            }
            "show" => targeted
                .iter()
                .map(|(s, e)| {
                    let name =
                        format!("{} S{s:02}E{e:02} - {}.mkv", wanted.title, download.release);
                    (PathBuf::from(sanitize(&name)), SIZE)
                })
                .collect(),
            _ => vec![(
                PathBuf::from(sanitize(&format!("{}.mkv", download.release))),
                SIZE,
            )],
        };
    }
    let plan = plan(library.kind, &wanted.kind, &files, &targeted);
    if plan.is_empty() {
        bail!("no media file in the download matches what was wanted");
    }

    let settings = torrents::settings(&state.db, &state.data_dir).await?;
    let titles: HashMap<(i64, i64), String> = sqlx::query_as::<_, (i64, i64, Option<String>)>(
        "SELECT season, episode, title FROM wanted_episodes WHERE wanted_id = ?",
    )
    .bind(wanted.id)
    .fetch_all(&state.db)
    .await?
    .into_iter()
    .filter_map(|(s, e, t)| Some(((s, e), t?)))
    .collect();

    let mut laid_out = Vec::new();
    for (position, planned) in plan.into_iter().enumerate() {
        let episode_title = planned.episode.and_then(|k| titles.get(&k)).cloned();
        let (dir, stem) = name_file(
            state,
            library.template(&settings, &wanted.kind),
            Path::new(first_folder),
            &title,
            &planned.video,
            position as i64 + 1,
            planned.episode.map(|e| (e, episode_title)),
        )
        .await?;
        let stem = Some(stem);
        laid_out.push((planned, dir, stem));
    }
    Ok(Layout {
        wanted,
        library,
        folders,
        files: laid_out,
        guessed,
        album_folder: None,
    })
}

/// Where a download's files will go, each relative to its library's folder.
#[derive(Debug, serde::Serialize, utoipa::ToSchema)]
pub struct ImportPlan {
    pub library_id: i64,
    pub library: String,
    /// Each media file's path below the library folder, e.g. `Dune (2021)/Dune (2021).mkv`.
    pub files: Vec<String>,
    /// The folder the files share below the library folder ('' at its top).
    pub folder: String,
    /// The torrent's files aren't known yet (a magnet waiting for a peer): the folder is right,
    /// the names are guessed from the release; an album's tracks aren't listed.
    pub guessed: bool,
}

/// Where download `download_id`'s files will go when it's imported.
pub async fn plan_of(state: &AppState, download_id: i64) -> Result<ImportPlan> {
    let download: DownloadRow = sqlx::query_as(
        "SELECT wanted_id, season, episodes, completed_at, library_id, coalesce(release_title, name) AS release FROM downloads WHERE id = ?",
    )
    .bind(download_id)
    .fetch_optional(&state.db)
    .await?
    .context("no such download")?;
    let layout = layout(state, download_id, &download).await?;
    let library: String = sqlx::query_scalar("SELECT name FROM libraries WHERE id = ?")
        .bind(layout.wanted.library_id)
        .fetch_one(&state.db)
        .await?;
    let relative = |path: &Path| -> PathBuf {
        layout
            .folders
            .iter()
            .find_map(|root| path.strip_prefix(root).ok())
            .unwrap_or(path)
            .to_path_buf()
    };
    let paths: Vec<PathBuf> = layout
        .files
        .iter()
        .map(|(planned, dir, stem)| {
            relative(&dir.join(file_name(&planned.video, stem.as_deref(), &planned.video)))
        })
        .collect();
    let folder = match &layout.album_folder {
        Some(folder) => relative(folder),
        None => shared_folder(&paths),
    };
    Ok(ImportPlan {
        library_id: layout.wanted.library_id,
        library,
        files: paths
            .iter()
            .map(|p| p.to_string_lossy().into_owned())
            .collect(),
        folder: folder.to_string_lossy().into_owned(),
        guessed: layout.guessed,
    })
}

/// The folder all `paths` share (empty when none, or at the top).
fn shared_folder(paths: &[PathBuf]) -> PathBuf {
    let mut shared: Option<Vec<Component>> = None;
    for path in paths {
        let parts: Vec<Component> = path
            .parent()
            .map(|p| p.components().collect())
            .unwrap_or_default();
        shared = Some(match shared {
            None => parts,
            Some(before) => before
                .into_iter()
                .zip(parts)
                .take_while(|(a, b)| a == b)
                .map(|(a, _)| a)
                .collect(),
        });
    }
    shared.unwrap_or_default().iter().collect()
}

/// After the files are in: older copies replaced, the folders indexed, the title matched,
/// subtitles fetched.
async fn finish(
    state: &AppState,
    wanted: &Wanted,
    library: &LibraryRow,
    imported_videos: Vec<(Option<(i64, i64)>, PathBuf)>,
) -> Result<()> {
    // Only the folders this import touched are indexed: no library scan.
    let mut touched: Vec<PathBuf> = imported_videos
        .iter()
        .filter_map(|(_, video)| video.parent().map(Path::to_path_buf))
        .collect();
    // shortcut: albums are never replaced, as lossy tracks don't tell their quality (see monitor::album_quality).
    if library.replace_upgrades && wanted.kind != "album" {
        for (episode, video) in &imported_videos {
            let removed = remove_older(state, wanted, *episode, video).await?;
            touched.extend(
                removed
                    .iter()
                    .filter_map(|p| p.parent().map(Path::to_path_buf)),
            );
        }
    }

    // Plex sees the same folders change, without holding up the import.
    {
        let (state, kind, folders) = (state.clone(), wanted.kind.clone(), touched.clone());
        tokio::spawn(async move {
            if let Err(e) = crate::connections::plex::rescan(&state, &kind, &folders).await {
                warn!(error = format!("{e:#}"), "Plex wasn't asked to rescan");
            }
        });
    }
    state.scanner.scan_dirs(wanted.library_id, touched).await?;
    match_item(state, wanted, &imported_videos[0].1).await?;
    for (_, video) in imported_videos.iter().filter(|_| wanted.kind != "album") {
        if let Err(e) = fetch_subtitles(state, video).await {
            warn!(video = %video.display(), error = format!("{e:#}"), "automatic subtitles failed");
        }
    }
    Ok(())
}

/// Downloads the best subtitle for each automatic language the file lacks (embedded, next to it,
/// or downloaded). Only a match by file hash or by ids is taken, never one by title alone.
async fn fetch_subtitles(state: &AppState, video: &Path) -> Result<()> {
    let wanted = crate::api::subtitles::languages(&state.db).await?;
    let Some(creds) = crate::subtitles::opensubtitles::credentials(&state.db).await? else {
        return Ok(());
    };
    if wanted.is_empty() {
        return Ok(());
    }
    let Some(file_id): Option<i64> =
        sqlx::query_scalar("SELECT id FROM media_files WHERE path = ?")
            .bind(video.to_string_lossy())
            .fetch_optional(&state.db)
            .await?
    else {
        return Ok(());
    };
    let mut have: Vec<String> = crate::subtitles::external(
        &state.db,
        &crate::share::Blocking::new(&state.shares),
        file_id,
        video,
    )
    .await?
    .into_iter()
    .filter_map(|e| e.language)
    .collect();
    let input = PathBuf::from(state.shares.input(&video.to_string_lossy()));
    if let Ok(info) = crate::media::probe(&state.ffprobe, &input).await {
        have.extend(info.subtitles.into_iter().filter_map(|s| s.language));
    }
    let query = crate::subtitles::query_for(
        &state.db,
        &crate::share::Blocking::new(&state.shares),
        file_id,
        video,
    )
    .await?;
    let has_ids = query.imdb.is_some()
        || query.tmdb.is_some()
        || query.parent_imdb.is_some()
        || query.parent_tmdb.is_some();
    for language in wanted {
        if have
            .iter()
            .any(|h| crate::playback::decide::same_language(h, &language))
        {
            continue;
        }
        let found = crate::subtitles::opensubtitles::search(
            &state.metadata.http,
            &creds,
            &query,
            &language,
        )
        .await?;
        let Some(best) = found
            .into_iter()
            .find(|f| (f.exact || has_ids) && !f.forced)
        else {
            continue;
        };
        crate::subtitles::save(
            &state.db,
            &state.data_dir,
            &state.metadata.http,
            &creds,
            file_id,
            &best,
        )
        .await?;
        info!(video = %video.display(), language, "subtitles downloaded");
    }
    Ok(())
}

/// Which files to import: the largest video for a movie; for a show, each video naming a targeted
/// episode (a lone video in a one-episode download is that episode). Subtitles follow their video.
/// An album takes every track, its covers going with the first.
fn plan(
    library: LibraryKind,
    kind: &str,
    files: &[(PathBuf, u64)],
    targeted: &BTreeSet<(i64, i64)>,
) -> Vec<Planned> {
    let videos: Vec<&(PathBuf, u64)> = files
        .iter()
        .filter(|(path, size)| parse::is_media(library, path, *size))
        .collect();
    let subtitles_of = |video: &Path| -> Vec<PathBuf> {
        let stem = parse::stem(video);
        files
            .iter()
            .map(|(p, _)| p)
            .filter(|p| {
                p.extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| SUBTITLE_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
                    && p.file_name().and_then(|n| n.to_str()).is_some_and(|name| {
                        // Not "Show - 10.srt" with "Show - 1.mkv".
                        let names = files.iter().filter_map(|(f, _)| f.file_name()?.to_str());
                        parse::goes_with(name, stem, names)
                    })
            })
            .cloned()
            .collect()
    };
    if kind == "album" {
        let covers: Vec<PathBuf> = files
            .iter()
            .map(|(p, _)| p)
            .filter(|p| {
                let lower = |s: Option<&std::ffi::OsStr>| {
                    s.map(|s| s.to_string_lossy().to_lowercase())
                        .unwrap_or_default()
                };
                COVER_NAMES.contains(&lower(p.file_stem()).as_str())
                    && COVER_EXTENSIONS.contains(&lower(p.extension()).as_str())
            })
            .cloned()
            .collect();
        let mut tracks: Vec<Planned> = videos
            .iter()
            .map(|(track, size)| Planned {
                video: track.clone(),
                size: *size,
                episode: None,
                subtitles: Vec::new(),
            })
            .collect();
        tracks.sort_by(|a, b| a.video.cmp(&b.video));
        if let Some(first) = tracks.first_mut() {
            first.subtitles = covers;
        }
        return tracks;
    }
    if kind == "movie" {
        return videos
            .iter()
            .max_by_key(|(_, size)| *size)
            .map(|(video, size)| Planned {
                video: video.clone(),
                size: *size,
                episode: None,
                subtitles: subtitles_of(video),
            })
            .into_iter()
            .collect();
    }
    let mut planned = Vec::new();
    let mut taken = BTreeSet::new();
    for (video, size) in &videos {
        let info = release::parse(parse::stem(video));
        let episode = match (info.season, info.episodes.first()) {
            (Some(season), Some(episode)) => Some((season, *episode)),
            _ if videos.len() == 1 && targeted.len() == 1 => targeted.first().copied(),
            _ => None,
        };
        if let Some(episode) = episode.filter(|e| targeted.contains(e))
            && taken.insert(episode)
        {
            planned.push(Planned {
                video: video.clone(),
                size: *size,
                episode: Some(episode),
                subtitles: subtitles_of(video),
            });
        }
    }
    planned
}

/// The provider ids of a wanted title, for `{tmdb}`, `{imdb}`, `{tvdb}`, `{tvmaze}`.
pub fn ids(wanted: &Wanted) -> std::collections::BTreeMap<String, String> {
    let mut ids = wanted.external_ids.0.clone();
    ids.entry(wanted.provider.clone())
        .or_insert_with(|| wanted.provider_id.clone());
    ids
}

/// Files of the movie, show or album already in the library: (file path, library folder, season).
async fn existing(db: &SqlitePool, wanted: &Wanted) -> Result<Vec<(String, String, Option<i64>)>> {
    Ok(if wanted.kind == "album" {
        sqlx::query_as(
            "SELECT f.path, lf.path, NULL FROM items a JOIN items t ON t.parent_id = a.id
             JOIN media_files f ON f.item_id = t.id
             JOIN library_folders lf ON lf.id = f.folder_id
             WHERE a.library_id = ? AND a.kind = 'album' AND json_extract(a.external_ids, '$.musicbrainz') = ?",
        )
        .bind(wanted.library_id)
        .bind(&wanted.provider_id)
        .fetch_all(db)
        .await?
    } else if wanted.kind == "movie" {
        sqlx::query_as(
            "SELECT f.path, lf.path, NULL FROM items i JOIN media_files f ON f.item_id = i.id
             JOIN library_folders lf ON lf.id = f.folder_id
             WHERE i.library_id = ? AND i.kind = 'movie' AND json_extract(i.external_ids, '$.tmdb') = ?",
        )
        .bind(wanted.library_id)
        .bind(&wanted.provider_id)
        .fetch_all(db)
        .await?
    } else {
        sqlx::query_as(
            "SELECT f.path, lf.path, s.index_number FROM items sh
             JOIN items s ON s.parent_id = sh.id AND s.kind = 'season'
             JOIN items e ON e.parent_id = s.id
             JOIN media_files f ON f.item_id = e.id
             JOIN library_folders lf ON lf.id = f.folder_id
             WHERE sh.library_id = ? AND sh.kind = 'show' AND json_extract(sh.external_ids, '$.tvmaze') = ?",
        )
        .bind(wanted.library_id)
        .bind(&wanted.provider_id)
        .fetch_all(db)
        .await?
    })
}

/// `dir/name`, or the folder already in `dir` whose name differs only in case ("Season 01").
pub async fn existing_case(files: &Shares, dir: &Path, name: &str) -> PathBuf {
    let lower = name.to_lowercase();
    files
        .list(&dir.to_string_lossy())
        .await
        .into_iter()
        .flatten()
        .find(|(entry, meta)| meta.is_dir && entry.to_lowercase() == lower)
        .map_or_else(|| dir.join(name), |(entry, _)| dir.join(entry))
}

/// The folder the movie or show already uses in the library, else a new one under `first_folder`.
async fn destination(
    state: &AppState,
    title: &Title,
    episode: Option<(i64, i64)>,
    first_folder: &Path,
) -> PathBuf {
    let existing = &title.existing;
    if title.kind == "album" {
        // The album's own folder, else Artist/Album (Year), reusing the artist's folder.
        if let Some(parent) = existing
            .first()
            .and_then(|(path, _, _)| Path::new(path).parent())
        {
            return parent.to_path_buf();
        }
        let artist = title.artist.as_deref().unwrap_or("Unknown Artist");
        let album = match title.year {
            Some(year) => format!("{} ({year})", title.title),
            None => title.title.clone(),
        };
        return existing_case(&state.shares, first_folder, &sanitize(artist))
            .await
            .join(sanitize(&album));
    }
    let season = episode.map(|(s, _)| s);
    // An episode of the same season already in the library: its folder.
    if let Some((path, _, _)) = existing
        .iter()
        .find(|(_, _, s)| season.is_some() && *s == season)
        && let Some(parent) = Path::new(path).parent()
    {
        return parent.to_path_buf();
    }
    let mut own_folder = None;
    for (path, root, _) in existing {
        let Some(first) = Path::new(path)
            .strip_prefix(root)
            .ok()
            .and_then(|r| r.components().next())
        else {
            continue;
        };
        let dir = Path::new(root).join(first.as_os_str());
        if matches!(first, Component::Normal(_))
            && state
                .shares
                .stat(&dir.to_string_lossy())
                .await
                .is_ok_and(|m| m.is_dir)
        {
            own_folder = Some(dir);
            break;
        }
    }
    let base = own_folder.unwrap_or_else(|| {
        let name = match (title.kind.as_str(), title.year) {
            ("movie", Some(year)) => format!("{} ({year})", title.title),
            _ => title.title.clone(),
        };
        first_folder.join(sanitize(&name))
    });
    match season {
        Some(0) => base.join("Specials"),
        Some(s) => base.join(format!("Season {s:02}")),
        None => base,
    }
}

/// The imported name: the original, or `stem` plus what follows the video's stem (".en.srt", ".mkv").
/// A track's disc, number and title: from its tags, else its file name, else `position`.
async fn track_info(path: &Path, position: i64) -> (Option<i64>, i64, Option<String>) {
    let file = path.to_path_buf();
    let tags = tokio::task::spawn_blocking(move || {
        use lofty::prelude::{Accessor, TaggedFileExt};
        let file = lofty::read_from_path(&file).ok()?;
        let tag = file.primary_tag().or_else(|| file.first_tag())?;
        Some((
            tag.disk().map(i64::from),
            tag.track().map(i64::from),
            tag.title().map(|t| t.to_string()),
        ))
    })
    .await
    .ok()
    .flatten()
    .unwrap_or_default();
    let (disc, track, title) = track_from_name(parse::stem(path));
    (
        tags.0.or(disc),
        tags.1.or(track).unwrap_or(position),
        tags.2.filter(|t| !t.trim().is_empty()).or(title),
    )
}

/// A track's disc, number and title from its file name: "01 Title", "01 - Title", "03. Title",
/// "1-02 - Title", "Artist - 04 - Title".
fn track_from_name(stem: &str) -> (Option<i64>, Option<i64>, Option<String>) {
    static NAME: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r"^(?:.*? - )?(?:(\d{1,2})[-.])?(\d{1,3})(?:\s*[-.]\s*|\s+)(.+)$")
            .expect("static")
    });
    match NAME.captures(stem.trim()) {
        Some(c) => (
            c.get(1).and_then(|d| d.as_str().parse().ok()),
            c.get(2).and_then(|t| t.as_str().parse().ok()),
            c.get(3)
                .map(|t| t.as_str().trim().to_owned())
                .filter(|t| !t.is_empty()),
        ),
        None => (
            None,
            None,
            Some(stem.trim().to_owned()).filter(|t| !t.is_empty()),
        ),
    }
}

fn file_name(file: &Path, stem: Option<&str>, video: &Path) -> String {
    let original = file
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let Some(stem) = stem else {
        return original;
    };
    let video_stem = parse::stem(video);
    let rest = original
        .get(video_stem.len()..)
        .filter(|_| {
            original
                .to_lowercase()
                .starts_with(&video_stem.to_lowercase())
        })
        .unwrap_or_default();
    format!("{stem}{rest}")
}

pub fn mtime(meta: &Meta) -> i64 {
    meta.mtime_ns / 1_000_000_000
}

/// Puts `source` in `dir` as `name`, or the next free name: hard-linked, or copied. False when that
/// file was there already.
pub async fn put(files: &Shares, source: &Path, dir: &Path, name: &str) -> Result<(PathBuf, bool)> {
    let size = tokio::fs::metadata(source)
        .await
        .with_context(|| format!("cannot read {}", source.display()))?
        .len();
    files
        .create_dir_all(&dir.to_string_lossy())
        .await
        .with_context(|| format!("cannot create {}", dir.display()))?;
    let dest = free_name(files, dir, name, size).await?;
    let dest_text = dest.to_string_lossy().into_owned();
    if files.exists(&dest_text).await {
        return Ok((dest, false));
    }
    if share::is_share(&dest_text) {
        // Onto a network share: copied under a temporary name, checked, then renamed.
        files
            .copy_in(source, &dest_text)
            .await
            .with_context(|| format!("cannot import into {}", dir.display()))?;
    } else {
        let (source_owned, dest_owned) = (source.to_path_buf(), dest.clone());
        tokio::task::spawn_blocking(move || link_or_copy(&source_owned, &dest_owned))
            .await?
            .with_context(|| format!("cannot import into {}", dir.display()))?;
    }
    Ok((dest, true))
}

/// Links or copies `source` into `dir` as `name` (never overwriting) and records it. Returns the path.
async fn transfer(
    state: &AppState,
    wanted: &Wanted,
    download_id: i64,
    planned: &Planned,
    source: &Path,
    dir: &Path,
    name: &str,
) -> Result<PathBuf> {
    let (db, files) = (&state.db, &state.shares);
    let (dest, placed) = put(files, source, dir, name).await?;
    let dest_text = dest.to_string_lossy().into_owned();
    if !placed {
        // There already: what is recorded about it stays. Not recorded, or changed since, it's the
        // owner's, and recording it as imported would let an upgrade delete it.
        sqlx::query("UPDATE imported_files SET download_id = ? WHERE path = ?")
            .bind(download_id)
            .bind(&dest_text)
            .execute(db)
            .await?;
        return Ok(dest);
    }
    let meta = files.stat(&dest_text).await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO imported_files (path, library_id, download_id, wanted_id, title_key, season, episode, size, mtime, imported_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, {NOW})
         ON CONFLICT (path) DO UPDATE SET download_id = excluded.download_id, size = excluded.size, mtime = excluded.mtime"
    )))
    .bind(dest.to_string_lossy())
    .bind(wanted.library_id)
    .bind(download_id)
    .bind(wanted.id)
    .bind(title_key(wanted))
    .bind(planned.episode.map(|e| e.0))
    .bind(planned.episode.map(|e| e.1))
    .bind(meta.size as i64)
    .bind(mtime(&meta))
    .execute(db)
    .await?;
    Ok(dest)
}

/// `dir/name`, or `name (2)`… when a different file holds it. A same-size file counts as imported already.
pub async fn free_name(files: &Shares, dir: &Path, name: &str, size: u64) -> Result<PathBuf> {
    let path = Path::new(name);
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let ext = path
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    for n in 1..1000 {
        let candidate = if n == 1 {
            dir.join(name)
        } else {
            dir.join(format!("{stem} ({n}){ext}"))
        };
        match files.stat(&candidate.to_string_lossy()).await {
            Err(_) => return Ok(candidate),
            Ok(meta) if meta.size == size => return Ok(candidate),
            Ok(_) => continue,
        }
    }
    Err(anyhow!("no free name for {name} in {}", dir.display()))
}

/// Hard link when possible; otherwise a copy through a temporary name, so no half file shows up.
fn link_or_copy(source: &Path, dest: &Path) -> std::io::Result<()> {
    if std::fs::hard_link(source, dest).is_ok() {
        return Ok(());
    }
    let mut part = dest.as_os_str().to_owned();
    part.push(".lithium-part");
    let part = PathBuf::from(part);
    let copied = std::fs::copy(source, &part).and_then(|_| std::fs::rename(&part, dest));
    if copied.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    copied
}

/// The title a file is imported for, kept after its wanted entry leaves the list.
fn title_key(wanted: &Wanted) -> String {
    format!("{}:{}:{}", wanted.kind, wanted.provider, wanted.provider_id)
}

/// After an upgrade: removes older files of the same movie or episode, but only those Lithium
/// imported and that are unchanged since (size and modification time). Their subtitles go too.
async fn remove_older(
    state: &AppState,
    wanted: &Wanted,
    episode: Option<(i64, i64)>,
    new_video: &Path,
) -> Result<Vec<PathBuf>> {
    let (db, files) = (&state.db, &state.shares);
    let mut removed = Vec::new();
    let new_quality = quality::rank(quality::of(&release::parse(parse::stem(new_video))));
    let older: Vec<(String, i64, i64)> = sqlx::query_as(
        "SELECT path, size, mtime FROM imported_files
         WHERE (wanted_id = ? OR title_key = ?) AND season IS ? AND episode IS ? AND path != ?",
    )
    .bind(wanted.id)
    .bind(title_key(wanted))
    .bind(episode.map(|e| e.0))
    .bind(episode.map(|e| e.1))
    .bind(new_video.to_string_lossy())
    .fetch_all(db)
    .await?;
    let new_stem = parse::stem(new_video);
    for (path, size, recorded_mtime) in older {
        let path = PathBuf::from(path);
        // Subtitles of the new video are not "older".
        if Path::new(&path).parent() == new_video.parent()
            && path
                .file_name()
                .is_some_and(|n| n.to_string_lossy().starts_with(new_stem))
        {
            continue;
        }
        let is_video = parse::is_media(LibraryKind::Movies, &path, size as u64);
        if is_video
            && quality::rank(quality::of(&release::parse(parse::stem(&path)))) >= new_quality
        {
            continue;
        }
        let Ok(meta) = files.stat(&path.to_string_lossy()).await else {
            continue;
        };
        if meta.size as i64 != size || mtime(&meta) != recorded_mtime {
            info!(path = %path.display(), "older file changed since import; kept");
            continue;
        }
        files.remove(&path.to_string_lossy()).await?;
        sqlx::query("DELETE FROM imported_files WHERE path = ?")
            .bind(path.to_string_lossy())
            .execute(db)
            .await?;
        info!(path = %path.display(), "older version removed after upgrade");
        removed.push(path);
    }
    Ok(removed)
}

/// Matches the imported item (the movie, the episode's show or the track's album) to the wanted entry's provider id.
async fn match_item(state: &AppState, wanted: &Wanted, video: &Path) -> Result<()> {
    let item: Option<i64> = sqlx::query_scalar("SELECT item_id FROM media_files WHERE path = ?")
        .bind(video.to_string_lossy())
        .fetch_optional(&state.db)
        .await?;
    let Some(item) = item else {
        bail!("the library scan didn't pick up {}", video.display());
    };
    let (target, kind, key) = if wanted.kind == "movie" {
        (Some(item), ItemKind::Movie, "tmdb")
    } else if wanted.kind == "album" {
        let album = sqlx::query_scalar("SELECT parent_id FROM items WHERE id = ?")
            .bind(item)
            .fetch_optional(&state.db)
            .await?
            .flatten();
        (album, ItemKind::Album, "musicbrainz")
    } else {
        let show = sqlx::query_scalar(
            "SELECT s.parent_id FROM items e JOIN items s ON s.id = e.parent_id WHERE e.id = ?",
        )
        .bind(item)
        .fetch_optional(&state.db)
        .await?
        .flatten();
        (show, ItemKind::Show, "tvmaze")
    };
    let Some(target) = target else {
        return Ok(());
    };
    let matched: Option<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT json_extract(external_ids, '$.{key}') FROM items WHERE id = ?"
    )))
    .bind(target)
    .fetch_one(&state.db)
    .await?;
    if matched.as_deref() != Some(wanted.provider_id.as_str()) {
        state
            .metadata
            .match_exact(target, kind, &wanted.provider_id)
            .await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {

    #[test]
    fn tracks_read_from_their_names() {
        assert_eq!(
            track_from_name("01 New Born"),
            (None, Some(1), Some("New Born".into()))
        );
        assert_eq!(
            track_from_name("02 - Bliss"),
            (None, Some(2), Some("Bliss".into()))
        );
        assert_eq!(
            track_from_name("03. Space Dementia"),
            (None, Some(3), Some("Space Dementia".into()))
        );
        assert_eq!(
            track_from_name("1-04 - Hyper Music"),
            (Some(1), Some(4), Some("Hyper Music".into()))
        );
        assert_eq!(
            track_from_name("Muse - 05 - Plug In Baby"),
            (None, Some(5), Some("Plug In Baby".into()))
        );
        assert_eq!(
            track_from_name("Citizen Erased"),
            (None, None, Some("Citizen Erased".into()))
        );
    }
    use super::*;

    fn files(names: &[(&str, u64)]) -> Vec<(PathBuf, u64)> {
        names
            .iter()
            .map(|(n, s)| (PathBuf::from(format!("/dl/{n}")), *s))
            .collect()
    }

    const GB: u64 = 1 << 30;

    #[test]
    fn movies_take_the_largest_video_and_its_subtitles() {
        let files = files(&[
            ("M/Movie.2010.1080p.mkv", 8 * GB),
            ("M/Movie.2010.1080p.en.srt", 50_000),
            ("M/Sample/movie.sample.mkv", 50_000_000),
            ("M/Extras.mkv", GB),
            ("M/readme.nfo", 100),
        ]);
        let plan = plan(LibraryKind::Movies, "movie", &files, &BTreeSet::new());
        assert_eq!(plan.len(), 1);
        assert_eq!(plan[0].video, PathBuf::from("/dl/M/Movie.2010.1080p.mkv"));
        assert_eq!(
            plan[0].subtitles,
            vec![PathBuf::from("/dl/M/Movie.2010.1080p.en.srt")]
        );
    }

    #[test]
    fn packs_map_files_to_targeted_episodes() {
        let files = files(&[
            ("P/Show.S01E01.720p.mkv", GB),
            ("P/Show.S01E02.720p.mkv", GB),
            ("P/Show.S01E03.720p.mkv", GB),
            ("P/Show.S02E01.720p.mkv", GB),
        ]);
        let targeted = BTreeSet::from([(1, 1), (1, 3)]);
        let plan = plan(LibraryKind::Shows, "show", &files, &targeted);
        let episodes: Vec<_> = plan.iter().map(|p| p.episode.unwrap()).collect();
        assert_eq!(episodes, [(1, 1), (1, 3)]);

        // A lone, oddly named video in a one-episode download is that episode.
        let lone = super::tests::files(&[("x/episode.mkv", GB)]);
        let plan = super::plan(LibraryKind::Shows, "show", &lone, &BTreeSet::from([(2, 5)]));
        assert_eq!(plan[0].episode, Some((2, 5)));
    }

    #[test]
    fn albums_take_every_track_and_the_cover() {
        let files = files(&[
            ("A/CD2/01 Five.flac", 30_000_000),
            ("A/CD1/01 One.flac", 30_000_000),
            ("A/cover.jpg", 200_000),
            ("A/scan/back.jpg", 200_000),
            ("A/album.log", 2_000),
            ("A/album.cue", 2_000),
        ]);
        let plan = plan(LibraryKind::Music, "album", &files, &BTreeSet::new());
        let tracks: Vec<_> = plan.iter().map(|p| p.video.clone()).collect();
        assert_eq!(
            tracks,
            [
                PathBuf::from("/dl/A/CD1/01 One.flac"),
                PathBuf::from("/dl/A/CD2/01 Five.flac")
            ]
        );
        assert_eq!(plan[0].subtitles, [PathBuf::from("/dl/A/cover.jpg")]);
        assert!(plan[1].subtitles.is_empty());
    }

    #[test]
    fn renamed_files_keep_their_suffixes() {
        let video = Path::new("/dl/Movie.2010.1080p.mkv");
        assert_eq!(
            file_name(video, Some("Movie (2010)"), video),
            "Movie (2010).mkv"
        );
        let sub = Path::new("/dl/Movie.2010.1080p.en.forced.srt");
        assert_eq!(
            file_name(sub, Some("Movie (2010)"), video),
            "Movie (2010).en.forced.srt"
        );
        assert_eq!(
            file_name(sub, None, video),
            "Movie.2010.1080p.en.forced.srt"
        );
    }
}
