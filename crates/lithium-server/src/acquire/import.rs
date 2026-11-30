//! Importing finished downloads into libraries.
//!
//! Files are hard-linked (same disk) or copied; the downloaded source is only ever read, so seeding
//! goes on. Lithium never overwrites a file, and only removes files it imported itself, unchanged.

use std::collections::{BTreeSet, HashMap};
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

use anyhow::{Context, Result, anyhow, bail};
use sqlx::SqlitePool;
use sqlx::types::Json as DbJson;
use tracing::{info, warn};

use super::monitor::{self, Wanted};
use super::{quality, release, torrents};
use crate::AppState;
use crate::auth::NOW;
use crate::library::{ItemKind, LibraryKind, parse};

const SUBTITLE_EXTENSIONS: &[&str] = &["srt", "ass", "ssa", "sub", "vtt"];
/// File names are kept well under the usual 255-byte limit.
const MAX_NAME_BYTES: usize = 180;

/// Finished downloads for a wanted entry that are neither imported nor failed to import.
pub async fn pending(db: &SqlitePool) -> Result<Vec<i64>> {
    Ok(sqlx::query_scalar(
        "SELECT id FROM downloads WHERE wanted_id IS NOT NULL AND completed_at IS NOT NULL
         AND imported_at IS NULL AND import_error IS NULL ORDER BY id",
    )
    .fetch_all(db)
    .await?)
}

/// Imports a download and records the outcome on it.
pub async fn import(state: &AppState, download_id: i64) -> Result<()> {
    let result = run(state, download_id).await;
    let error = result.as_ref().err().map(|e| format!("{e:#}"));
    sqlx::query(&format!(
        "UPDATE downloads SET imported_at = CASE WHEN ?1 IS NULL THEN {NOW} END, import_error = ?1 WHERE id = ?2"
    ))
    .bind(&error)
    .bind(download_id)
    .execute(&state.db)
    .await?;
    let wanted_id: Option<i64> = sqlx::query_scalar("SELECT wanted_id FROM downloads WHERE id = ?")
        .bind(download_id)
        .fetch_optional(&state.db)
        .await?
        .flatten();
    state.events.publish(
        "download.imported",
        serde_json::json!({ "id": download_id, "error": error }),
    );
    if let Some(id) = wanted_id {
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
}

#[derive(sqlx::FromRow)]
struct LibraryRow {
    kind: LibraryKind,
    rename_imports: bool,
    replace_upgrades: bool,
}

/// One video to import, with the episode it is (shows) and its subtitles.
#[derive(Debug, PartialEq)]
struct Planned {
    video: PathBuf,
    size: u64,
    episode: Option<(i64, i64)>,
    subtitles: Vec<PathBuf>,
}

async fn run(state: &AppState, download_id: i64) -> Result<()> {
    let download: DownloadRow = sqlx::query_as(
        "SELECT wanted_id, season, episodes, completed_at, library_id FROM downloads WHERE id = ?",
    )
    .bind(download_id)
    .fetch_optional(&state.db)
    .await?
    .context("the download is gone")?;
    if download.completed_at.is_none() {
        bail!("the download hasn't finished");
    }
    let mut wanted = match download.wanted_id {
        Some(id) => monitor::find(&state.db, id).await?,
        None => None,
    }
    .context("the download has no library to go to: choose one")?;
    // The download's own library wins over the wanted entry's.
    if let Some(library) = download.library_id {
        wanted.library_id = library;
    }
    let library: LibraryRow =
        sqlx::query_as("SELECT kind, rename_imports, replace_upgrades FROM libraries WHERE id = ?")
            .bind(wanted.library_id)
            .fetch_one(&state.db)
            .await?;
    let folders: Vec<String> =
        sqlx::query_scalar("SELECT path FROM library_folders WHERE library_id = ? ORDER BY id")
            .bind(wanted.library_id)
            .fetch_all(&state.db)
            .await?;
    let first_folder = folders.first().context("the library has no folder")?;

    let files = state.torrents.files(download_id).await?;
    if files.is_empty() {
        bail!("the downloaded files can't be found");
    }
    let targeted: BTreeSet<(i64, i64)> = if wanted.kind == "show" {
        let season = download.season.context("the download names no season")?;
        let episodes = download.episodes.map(|e| e.0).unwrap_or_default();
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
    let plan = plan(library.kind, &wanted.kind, &files, &targeted);
    if plan.is_empty() {
        bail!("no video file in the download matches what was wanted");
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

    let mut imported_videos = Vec::new();
    for planned in &plan {
        let (dir, stem) = if library.rename_imports {
            let template = if wanted.kind == "movie" {
                &settings.movie_template
            } else {
                &settings.episode_template
            };
            let naming = Naming {
                title: &wanted.title,
                year: wanted.year,
                episode: planned.episode,
                episode_title: planned
                    .episode
                    .and_then(|k| titles.get(&k))
                    .map(String::as_str),
                quality: quality_label(&planned.video),
            };
            let parts = render(template, &naming);
            let (file, folders) = parts.split_last().context("empty template")?;
            let dir = if template.contains('/') {
                // The template lays out the folders below the library folder.
                let root = item_root(&state.db, &wanted, Path::new(first_folder)).await?;
                folders
                    .iter()
                    .fold(root, |dir, part| existing_case(&dir, part))
            } else {
                destination(&state.db, &wanted, planned.episode, Path::new(first_folder)).await?
            };
            (dir, Some(file.clone()))
        } else {
            (
                destination(&state.db, &wanted, planned.episode, Path::new(first_folder)).await?,
                None,
            )
        };
        let video_name = file_name(&planned.video, stem.as_deref(), &planned.video);
        let video = transfer(
            &state.db,
            &wanted,
            download_id,
            planned,
            &planned.video,
            &dir,
            &video_name,
        )
        .await?;
        for subtitle in &planned.subtitles {
            let name = file_name(subtitle, stem.as_deref(), &planned.video);
            transfer(
                &state.db,
                &wanted,
                download_id,
                planned,
                subtitle,
                &dir,
                &name,
            )
            .await?;
        }
        imported_videos.push((planned.episode, video));
    }

    if library.replace_upgrades {
        for (episode, video) in &imported_videos {
            remove_older(&state.db, &wanted, *episode, video).await?;
        }
    }

    state.scanner.request(wanted.library_id);
    state.scanner.wait_idle(wanted.library_id).await;
    match_item(state, &wanted, &imported_videos[0].1).await?;
    for (_, video) in &imported_videos {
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
    let mut have: Vec<String> = crate::subtitles::external(&state.db, file_id, video)
        .await?
        .into_iter()
        .filter_map(|e| e.language)
        .collect();
    if let Ok(info) = crate::media::probe(&state.ffprobe, video).await {
        have.extend(info.subtitles.into_iter().filter_map(|s| s.language));
    }
    let query = crate::subtitles::query_for(&state.db, file_id, video).await?;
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
        let stem = parse::stem(video).to_lowercase();
        files
            .iter()
            .map(|(p, _)| p)
            .filter(|p| {
                p.extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| SUBTITLE_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
                    && p.file_name()
                        .is_some_and(|n| n.to_string_lossy().to_lowercase().starts_with(&stem))
            })
            .cloned()
            .collect()
    };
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

/// Files of the movie or show already in the library: (file path, library folder, season).
async fn existing(db: &SqlitePool, wanted: &Wanted) -> Result<Vec<(String, String, Option<i64>)>> {
    Ok(if wanted.kind == "movie" {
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
fn existing_case(dir: &Path, name: &str) -> PathBuf {
    let lower = name.to_lowercase();
    std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .find(|e| {
            e.file_name().to_string_lossy().to_lowercase() == lower
                && e.file_type().is_ok_and(|t| t.is_dir())
        })
        .map_or_else(|| dir.join(name), |e| e.path())
}

/// The library folder that already holds the movie or show, else `first_folder`.
async fn item_root(db: &SqlitePool, wanted: &Wanted, first_folder: &Path) -> Result<PathBuf> {
    Ok(existing(db, wanted).await?.into_iter().next().map_or_else(
        || first_folder.to_path_buf(),
        |(_, root, _)| PathBuf::from(root),
    ))
}

/// The folder the movie or show already uses in the library, else a new one under `first_folder`.
async fn destination(
    db: &SqlitePool,
    wanted: &Wanted,
    episode: Option<(i64, i64)>,
    first_folder: &Path,
) -> Result<PathBuf> {
    let existing = existing(db, wanted).await?;
    let season = episode.map(|(s, _)| s);
    // An episode of the same season already in the library: its folder.
    if let Some((path, _, _)) = existing
        .iter()
        .find(|(_, _, s)| season.is_some() && *s == season)
        && let Some(parent) = Path::new(path).parent()
    {
        return Ok(parent.to_path_buf());
    }
    let own_folder = existing.iter().find_map(|(path, root, _)| {
        let first = Path::new(path)
            .strip_prefix(root)
            .ok()?
            .components()
            .next()?;
        let dir = Path::new(root).join(first.as_os_str());
        (matches!(first, Component::Normal(_)) && dir.is_dir()).then_some(dir)
    });
    let base = own_folder.unwrap_or_else(|| {
        let name = match (wanted.kind.as_str(), wanted.year) {
            ("movie", Some(year)) => format!("{} ({year})", wanted.title),
            _ => wanted.title.clone(),
        };
        first_folder.join(sanitize(&name))
    });
    Ok(match season {
        Some(0) => base.join("Specials"),
        Some(s) => base.join(format!("Season {s:02}")),
        None => base,
    })
}

/// What a template's variables are filled with.
pub struct Naming<'a> {
    pub title: &'a str,
    pub year: Option<i64>,
    pub episode: Option<(i64, i64)>,
    pub episode_title: Option<&'a str>,
    /// "Bluray 1080p", or empty when unknown.
    pub quality: String,
}

/// The `{quality}` of a downloaded file, from its name.
fn quality_label(source: &Path) -> String {
    let quality = quality::of(&release::parse(parse::stem(source)));
    if quality == "unknown" {
        String::new()
    } else {
        quality::label(quality)
    }
}

/// Checks a template before it's saved: a relative path of at most 5 parts, without `\`, `.` or `..`.
pub fn check_template(template: &str) -> Result<(), String> {
    if template.len() > 200 {
        return Err("a template is at most 200 characters".into());
    }
    if template.contains('\\') {
        return Err("use / to separate folders, not \\".into());
    }
    if template.starts_with('/') {
        return Err("a template is a path inside the library: don't start it with /".into());
    }
    let parts: Vec<&str> = template.split('/').collect();
    if parts.len() > 5 {
        return Err("a template has at most 4 folders".into());
    }
    if parts.iter().any(|p| matches!(p.trim(), "" | "." | "..")) {
        return Err("every folder in a template needs a name (no empty, . or .. parts)".into());
    }
    Ok(())
}

/// Fills a template into path parts: its folders, then the file name (without extension).
/// {title} {year} {quality} (movies); {show} {season} {episode} {episode_title} {quality} (episodes).
/// A folder part that fills to nothing is dropped; each part is a safe name on its own.
pub fn render(template: &str, naming: &Naming) -> Vec<String> {
    let parts: Vec<&str> = template.split('/').collect();
    let last = parts.len() - 1;
    parts
        .iter()
        .enumerate()
        .filter_map(|(i, part)| {
            let filled = fill(part, naming);
            (i == last || !filled.is_empty()).then(|| sanitize(&filled))
        })
        .collect()
}

fn fill(part: &str, naming: &Naming) -> String {
    let (season, number) = naming
        .episode
        .map_or((String::new(), String::new()), |(s, e)| {
            (format!("{s:02}"), format!("{e:02}"))
        });
    let filled = part
        .replace("{title}", naming.title)
        .replace("{show}", naming.title)
        .replace(
            "{year}",
            &naming.year.map(|y| y.to_string()).unwrap_or_default(),
        )
        .replace("{quality}", &naming.quality)
        .replace("{season}", &season)
        .replace("{episode_title}", naming.episode_title.unwrap_or_default())
        .replace("{episode}", &number);
    // Empty values leave "()" or dangling " - " behind.
    let mut tidy = filled.replace("()", "");
    while tidy.contains(" -  - ") || tidy.contains("  ") {
        tidy = tidy.replace(" -  - ", " - ").replace("  ", " ");
    }
    tidy.trim()
        .trim_end_matches(" -")
        .trim_end_matches('-')
        .trim()
        .to_owned()
}

/// A safe file or folder name: no path separators, reserved or control characters; at most 180 bytes.
fn sanitize(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| {
            !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control()
        })
        .collect();
    let mut cleaned = cleaned.trim().trim_matches('.').trim().to_owned();
    while cleaned.len() > MAX_NAME_BYTES {
        cleaned.pop();
    }
    if cleaned.is_empty() {
        "Untitled".into()
    } else {
        cleaned
    }
}

/// The imported name: the original, or `stem` plus what follows the video's stem (".en.srt", ".mkv").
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

fn mtime(meta: &std::fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_secs() as i64)
}

/// Links or copies `source` into `dir` as `name` (never overwriting) and records it. Returns the path.
async fn transfer(
    db: &SqlitePool,
    wanted: &Wanted,
    download_id: i64,
    planned: &Planned,
    source: &Path,
    dir: &Path,
    name: &str,
) -> Result<PathBuf> {
    let size = tokio::fs::metadata(source)
        .await
        .with_context(|| format!("cannot read {}", source.display()))?
        .len();
    tokio::fs::create_dir_all(dir)
        .await
        .with_context(|| format!("cannot create {}", dir.display()))?;
    let dest = free_name(dir, name, size).await?;
    if tokio::fs::metadata(&dest).await.is_err() {
        let (source_owned, dest_owned) = (source.to_path_buf(), dest.clone());
        tokio::task::spawn_blocking(move || link_or_copy(&source_owned, &dest_owned))
            .await?
            .with_context(|| format!("cannot import into {}", dir.display()))?;
    }
    let meta = tokio::fs::metadata(&dest).await?;
    sqlx::query(&format!(
        "INSERT INTO imported_files (path, library_id, download_id, wanted_id, season, episode, size, mtime, imported_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, {NOW})
         ON CONFLICT (path) DO UPDATE SET download_id = excluded.download_id, size = excluded.size, mtime = excluded.mtime"
    ))
    .bind(dest.to_string_lossy())
    .bind(wanted.library_id)
    .bind(download_id)
    .bind(wanted.id)
    .bind(planned.episode.map(|e| e.0))
    .bind(planned.episode.map(|e| e.1))
    .bind(meta.len() as i64)
    .bind(mtime(&meta))
    .execute(db)
    .await?;
    Ok(dest)
}

/// `dir/name`, or `name (2)`… when a different file holds it. A same-size file counts as imported already.
async fn free_name(dir: &Path, name: &str, size: u64) -> Result<PathBuf> {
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
        match tokio::fs::metadata(&candidate).await {
            Err(_) => return Ok(candidate),
            Ok(meta) if meta.len() == size => return Ok(candidate),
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

/// After an upgrade: removes older files of the same movie or episode, but only those Lithium
/// imported and that are unchanged since (size and modification time). Their subtitles go too.
async fn remove_older(
    db: &SqlitePool,
    wanted: &Wanted,
    episode: Option<(i64, i64)>,
    new_video: &Path,
) -> Result<()> {
    let new_quality = quality::rank(quality::of(&release::parse(parse::stem(new_video))));
    let older: Vec<(String, i64, i64)> = sqlx::query_as(
        "SELECT path, size, mtime FROM imported_files
         WHERE wanted_id = ? AND season IS ? AND episode IS ? AND path != ?",
    )
    .bind(wanted.id)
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
        let Ok(meta) = tokio::fs::metadata(&path).await else {
            continue;
        };
        if meta.len() as i64 != size || mtime(&meta) != recorded_mtime {
            info!(path = %path.display(), "older file changed since import; kept");
            continue;
        }
        tokio::fs::remove_file(&path).await?;
        sqlx::query("DELETE FROM imported_files WHERE path = ?")
            .bind(path.to_string_lossy())
            .execute(db)
            .await?;
        info!(path = %path.display(), "older version removed after upgrade");
    }
    Ok(())
}

/// Matches the imported item (the movie, or the episode's show) to the wanted entry's provider id.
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
    let matched: Option<String> = sqlx::query_scalar(&format!(
        "SELECT json_extract(external_ids, '$.{key}') FROM items WHERE id = ?"
    ))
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

    fn naming<'a>(
        title: &'a str,
        year: Option<i64>,
        episode: Option<(i64, i64)>,
        episode_title: Option<&'a str>,
        quality: &str,
    ) -> Naming<'a> {
        Naming {
            title,
            year,
            episode,
            episode_title,
            quality: quality.into(),
        }
    }

    #[test]
    fn templates_fill_and_tidy() {
        let quality = quality_label(Path::new("Breaking.Bad.S01E02.720p.HDTV.x264.mkv"));
        let episode = naming(
            "Breaking Bad",
            Some(2008),
            Some((1, 2)),
            Some("Cat's in the Bag"),
            &quality,
        );
        assert_eq!(
            render(torrents::DEFAULT_EPISODE_TEMPLATE, &episode),
            ["Breaking Bad - S01E02 - Cat's in the Bag - HDTV 720p"]
        );
        let movie = naming("Alien: Romulus", None, None, None, "");
        assert_eq!(
            render(torrents::DEFAULT_MOVIE_TEMPLATE, &movie),
            ["Alien Romulus"]
        );
    }

    #[test]
    fn templates_make_folders() {
        let episode = naming(
            "Breaking Bad",
            Some(2008),
            Some((1, 2)),
            Some("Cat's in the Bag"),
            "",
        );
        assert_eq!(
            render(
                "{show}/season {season}/{episode} - {episode_title}",
                &episode
            ),
            ["Breaking Bad", "season 01", "02 - Cat's in the Bag"]
        );
        // A folder that fills to nothing is dropped; a title can't add a folder.
        let movie = naming("AC/DC: Live", None, None, None, "");
        assert_eq!(
            render("{quality}/{title} ({year})/{title}", &movie),
            ["ACDC Live", "ACDC Live"]
        );
        assert_eq!(
            render("{title}/{quality}", &movie),
            ["ACDC Live", "Untitled"]
        );
    }

    #[test]
    fn unsafe_templates_are_refused() {
        for ok in [
            "{title}",
            "{show}/Season {season}/{show} S{season}E{episode}",
            "a/b/c/d/e",
        ] {
            assert_eq!(check_template(ok), Ok(()), "{ok}");
        }
        for bad in [
            "/{title}",
            "../{title}",
            "{show}/./x",
            "{show}//x",
            "{show}/",
            "a\\b",
            "a/b/c/d/e/f",
            &"x".repeat(201),
        ] {
            assert!(check_template(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn names_are_safe() {
        assert_eq!(sanitize("a/b\\c:d*e?f\"g<h>i|j"), "abcdefghij");
        assert_eq!(sanitize("  ..hidden.. "), "hidden");
        assert_eq!(sanitize("///"), "Untitled");
        assert!(sanitize(&"é".repeat(200)).len() <= MAX_NAME_BYTES);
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
