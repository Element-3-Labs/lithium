//! Media uploaded by an admin into a library ("Import media"): the files arrive in pieces in a
//! folder of their own, then are named and filed as an import is, and matched to a provider's
//! title or described by hand. One import is one title: a movie, a video, a show's episodes or an
//! album.
//!
//! What was received is the files' own length, so an upload goes on after a cut or a restart.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, SystemTime};

use anyhow::{Context, Result, anyhow, bail};
use axum::body::Body;
use futures_util::TryStreamExt;
use serde::{Deserialize, Serialize};
use tokio::io::AsyncWriteExt;
use tracing::{info, warn};
use utoipa::ToSchema;

use super::{ItemKind, LibraryKind, parse};
use crate::AppState;
use crate::acquire::{import, naming, torrents};
use crate::error::ApiError;
use crate::linked::copy;
use crate::metadata::nfo::{self, Nfo};
use crate::metadata::{self, Matched, musicbrainz, tmdb, tvmaze};

/// Files in one import (a long show, with subtitles).
const MAX_FILES: usize = 1000;
/// An upload nobody went on with for this long is deleted.
const ABANDONED: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const MANIFEST: &str = "import.json";
const POSTER: &str = "poster.jpg";
/// The tallest poster kept.
const POSTER_SIDE: u32 = 2000;

/// A file to upload: its name, and its size in bytes.
#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct UploadFile {
    pub name: String,
    pub size: u64,
}

/// What the import folder says about itself.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Manifest {
    library_id: i64,
    files: Vec<UploadFile>,
    /// Everything arrived and is being filed: the files may differ from what was sent (tags).
    #[serde(default)]
    complete: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum MediaImportState {
    #[default]
    Uploading,
    /// Being put in the library.
    Importing,
    Done,
    Failed,
}

/// How an import ended, or where it is, once its upload is finished. In memory: after a restart it
/// is an upload with everything received, to finish again.
#[derive(Debug, Clone, Default)]
struct Status {
    state: MediaImportState,
    error: Option<String>,
    item_id: Option<i64>,
}

static STATUS: LazyLock<Mutex<HashMap<String, Status>>> = LazyLock::new(Mutex::default);
/// Files being received now (import, file): one request at a time writes to a file.
static RECEIVING: LazyLock<Mutex<HashSet<(String, usize)>>> = LazyLock::new(Mutex::default);

/// A media import, and how far its upload is.
#[derive(Debug, Serialize, ToSchema)]
pub struct MediaImport {
    pub id: String,
    pub library_id: i64,
    pub state: MediaImportState,
    pub files: Vec<ImportFile>,
    /// Why it failed; it can be finished again.
    pub error: Option<String>,
    /// The title it became (the movie, video, show or album), once done.
    pub item_id: Option<i64>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ImportFile {
    pub name: String,
    pub size: u64,
    /// Bytes received so far: where the upload goes on.
    pub received: u64,
    /// A music file's own tags, once it is all there.
    pub tags: Option<MusicTags>,
}

#[derive(Debug, Clone, Default, Serialize, ToSchema)]
pub struct MusicTags {
    /// The album's artist, else the track's.
    pub artist: Option<String>,
    pub album: Option<String>,
    pub year: Option<i64>,
    pub genre: Option<String>,
    pub disc: Option<i64>,
    pub track: Option<i64>,
    pub title: Option<String>,
}

/// What a file is in its show or album.
#[derive(Debug, Clone, Default, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct FileInfo {
    /// The file's place in the import's list, from 0.
    pub file: usize,
    /// Shows: required for each video.
    pub season: Option<i64>,
    pub episode: Option<i64>,
    pub disc: Option<i64>,
    pub track: Option<i64>,
    /// The episode's or track's title. An episode of a matched show has the provider's.
    pub title: Option<String>,
}

/// A title as described by hand.
#[derive(Debug, Clone, Default, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ImportDetails {
    pub title: String,
    pub year: Option<i64>,
    /// `YYYY-MM-DD`.
    pub air_date: Option<String>,
    pub overview: Option<String>,
    pub tagline: Option<String>,
    #[serde(default)]
    pub genres: Vec<String>,
    #[serde(default)]
    pub studios: Vec<String>,
}

/// What the upload is: exactly one of `provider_id`, `item_id` and `details`.
#[derive(Debug, Clone, Default, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct FinishImport {
    /// TMDB id (movies), TVmaze id (shows) or MusicBrainz release-group id (albums).
    pub provider_id: Option<String>,
    /// A show or an album already in the library, which these files join.
    pub item_id: Option<i64>,
    /// Described by hand: an NFO beside the media keeps it.
    pub details: Option<ImportDetails>,
    /// Albums: the artist (required by hand; else used when the provider names none).
    pub artist: Option<String>,
    #[serde(default)]
    pub files: Vec<FileInfo>,
}

// ---- receiving ----

async fn root(state: &AppState) -> Result<PathBuf> {
    let settings = torrents::settings(&state.db, &state.data_dir).await?;
    // Hidden: the downloads folder's leftovers never list it.
    Ok(Path::new(&settings.folder).join(".imports"))
}

/// The folder of import `id`, and what it says. Only ids this server gave are looked up.
async fn open(state: &AppState, id: &str) -> Result<(PathBuf, Manifest), ApiError> {
    let id = uuid::Uuid::parse_str(id).map_err(|_| ApiError::NotFound)?;
    let dir = root(state).await?.join(id.simple().to_string());
    let bytes = tokio::fs::read(dir.join(MANIFEST))
        .await
        .map_err(|_| ApiError::NotFound)?;
    let manifest = serde_json::from_slice(&bytes).map_err(anyhow::Error::from)?;
    Ok((dir, manifest))
}

async fn save(dir: &Path, manifest: &Manifest) -> Result<()> {
    let tmp = dir.join("import.json.tmp");
    tokio::fs::write(&tmp, serde_json::to_vec(manifest)?).await?;
    tokio::fs::rename(&tmp, dir.join(MANIFEST)).await?;
    Ok(())
}

/// Where file `n` arrives: each in its own folder, so two of one name don't meet.
fn place(dir: &Path, n: usize, file: &UploadFile) -> PathBuf {
    dir.join(n.to_string()).join(&file.name)
}

fn extension(name: &str) -> String {
    Path::new(name)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

fn is_subtitle(name: &str) -> bool {
    import::SUBTITLE_EXTENSIONS.contains(&extension(name).as_str())
}

fn is_cover(name: &str) -> bool {
    import::COVER_NAMES.contains(&parse::stem(Path::new(name)).to_lowercase().as_str())
        && import::COVER_EXTENSIONS.contains(&extension(name).as_str())
}

/// Whether `name` may come along with a library's media: subtitles, lyrics, covers.
fn goes_along(kind: LibraryKind, name: &str) -> bool {
    match kind {
        LibraryKind::Music => extension(name) == "lrc" || is_cover(name),
        _ => is_subtitle(name),
    }
}

/// The library's kind, when files can be put in it.
async fn target_kind(state: &AppState, library: i64) -> Result<LibraryKind, ApiError> {
    let row: Option<(LibraryKind, bool)> =
        sqlx::query_as("SELECT kind, source = 'folders' FROM libraries WHERE id = ?")
            .bind(library)
            .fetch_optional(&state.db)
            .await?;
    match row {
        None => Err(ApiError::NotFound),
        Some((LibraryKind::Radio, _) | (_, false)) => Err(ApiError::BadRequest(
            "this library has no folder to put files in".into(),
        )),
        Some((kind, true)) => Ok(kind),
    }
}

/// Starts an import of `files` into `library`.
pub async fn create(
    state: &AppState,
    library: i64,
    files: Vec<UploadFile>,
) -> Result<MediaImport, ApiError> {
    let kind = target_kind(state, library).await?;
    if files.len() > MAX_FILES {
        return Err(ApiError::BadRequest(format!(
            "at most {MAX_FILES} files at once"
        )));
    }
    let files: Vec<UploadFile> = files
        .into_iter()
        .map(|f| UploadFile {
            name: copy::plain(&f.name),
            size: f.size,
        })
        .collect();
    let mut media = 0;
    for file in &files {
        if file.size > 0 && parse::is_media(kind, Path::new(&file.name), file.size) {
            media += 1;
        } else if file.size == 0 || !goes_along(kind, &file.name) {
            return Err(ApiError::BadRequest(format!(
                "{} can't go in this library",
                file.name
            )));
        }
    }
    if media == 0 {
        return Err(ApiError::BadRequest("there is no media file".into()));
    }
    if media > 1 && matches!(kind, LibraryKind::Movies | LibraryKind::Other) {
        return Err(ApiError::BadRequest(
            "one movie or video per import: start one for each".into(),
        ));
    }
    let root = root(state).await?;
    tokio::fs::create_dir_all(&root)
        .await
        .with_context(|| format!("cannot create {}", root.display()))?;
    room(state, library, &root, files.iter().map(|f| f.size).sum()).await?;

    let id = uuid::Uuid::new_v4().simple().to_string();
    let dir = root.join(&id);
    for n in 0..files.len() {
        tokio::fs::create_dir_all(dir.join(n.to_string()))
            .await
            .map_err(anyhow::Error::from)?;
    }
    let manifest = Manifest {
        library_id: library,
        files,
        complete: false,
    };
    save(&dir, &manifest).await?;
    describe(&id, &dir, &manifest).await
}

/// Refuses an upload that doesn't fit where it arrives, or in the library.
async fn room(state: &AppState, library: i64, root: &Path, size: u64) -> Result<(), ApiError> {
    let folder = copy::first_folder(state, library)
        .await?
        .ok_or_else(|| ApiError::BadRequest("the library has no folder".into()))?;
    for (path, what) in [
        (root.to_string_lossy().into_owned(), "downloads folder"),
        (folder, "library's folder"),
    ] {
        // A disk that doesn't say is tried.
        if let Ok((_, free)) = state.shares.space(&path).await
            && free < size
        {
            return Err(ApiError::Rejected(
                axum::http::StatusCode::INSUFFICIENT_STORAGE,
                format!(
                    "not enough room on the {what}'s disk: {:.1} GB needed, {:.1} GB free",
                    size as f64 / 1e9,
                    free as f64 / 1e9
                ),
            ));
        }
    }
    Ok(())
}

async fn received(dir: &Path, manifest: &Manifest, n: usize) -> u64 {
    let file = &manifest.files[n];
    if manifest.complete {
        return file.size;
    }
    tokio::fs::metadata(place(dir, n, file))
        .await
        .map_or(0, |m| m.len())
}

async fn describe(id: &str, dir: &Path, manifest: &Manifest) -> Result<MediaImport, ApiError> {
    let status = STATUS
        .lock()
        .expect("status lock")
        .get(id)
        .cloned()
        .unwrap_or_default();
    let mut files = Vec::with_capacity(manifest.files.len());
    for (n, file) in manifest.files.iter().enumerate() {
        let received = received(dir, manifest, n).await;
        let music = parse::AUDIO_EXTENSIONS.contains(&extension(&file.name).as_str());
        let tags = if music && received == file.size {
            let path = place(dir, n, file);
            tokio::task::spawn_blocking(move || read_tags(&path))
                .await
                .map_err(anyhow::Error::from)?
        } else {
            None
        };
        files.push(ImportFile {
            name: file.name.clone(),
            size: file.size,
            received,
            tags,
        });
    }
    Ok(MediaImport {
        id: id.to_owned(),
        library_id: manifest.library_id,
        state: status.state,
        files,
        error: status.error,
        item_id: status.item_id,
    })
}

pub async fn get(state: &AppState, id: &str) -> Result<MediaImport, ApiError> {
    match open(state, id).await {
        Ok((dir, manifest)) => {
            let id = dir.file_name().unwrap_or_default().to_string_lossy();
            describe(&id, &dir, &manifest).await
        }
        // Done: its folder is gone.
        Err(ApiError::NotFound) => {
            let status = STATUS.lock().expect("status lock").get(id).cloned();
            let status = status.ok_or(ApiError::NotFound)?;
            Ok(MediaImport {
                id: id.to_owned(),
                library_id: 0,
                state: status.state,
                files: Vec::new(),
                error: status.error,
                item_id: status.item_id,
            })
        }
        Err(e) => Err(e),
    }
}

/// The imports not done yet.
pub async fn list(state: &AppState) -> Result<Vec<MediaImport>, ApiError> {
    let mut out = Vec::new();
    let Ok(mut entries) = tokio::fs::read_dir(root(state).await?).await else {
        return Ok(out);
    };
    while let Some(entry) = entries.next_entry().await.map_err(anyhow::Error::from)? {
        match get(state, &entry.file_name().to_string_lossy()).await {
            Ok(import) if !import.files.is_empty() => out.push(import),
            Ok(_) | Err(ApiError::NotFound) => {}
            Err(e) => return Err(e),
        }
    }
    out.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(out)
}

/// Frees the file for the next request, however this one ends.
struct Receiving((String, usize));

impl Receiving {
    fn start(id: &str, n: usize) -> Option<Self> {
        let key = (id.to_owned(), n);
        RECEIVING
            .lock()
            .expect("receiving lock")
            .insert(key.clone())
            .then_some(Self(key))
    }
}

impl Drop for Receiving {
    fn drop(&mut self) {
        RECEIVING.lock().expect("receiving lock").remove(&self.0);
    }
}

/// Adds `body` to file `n` at `offset`, which is what was received so far. Returns the bytes
/// received now. What arrived before a cut is kept.
pub async fn receive(
    state: &AppState,
    id: &str,
    n: usize,
    offset: u64,
    body: Body,
) -> Result<u64, ApiError> {
    let (dir, manifest) = open(state, id).await?;
    let file = manifest.files.get(n).ok_or(ApiError::NotFound)?;
    let busy = || ApiError::Conflict("this file is still being received".into());
    if manifest.complete {
        return Err(ApiError::Conflict("this upload is finished".into()));
    }
    let key = dir.file_name().unwrap_or_default().to_string_lossy();
    let _receiving = Receiving::start(&key, n).ok_or_else(busy)?;
    let mut have = received(&dir, &manifest, n).await;
    if offset != have {
        return Err(ApiError::Conflict(format!("{have} bytes received")));
    }
    let mut out = tokio::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(place(&dir, n, file))
        .await
        .map_err(anyhow::Error::from)?;
    let mut stream = body.into_data_stream();
    let result = loop {
        match stream.try_next().await {
            Ok(None) => break Ok(()),
            Ok(Some(chunk)) => {
                if have + chunk.len() as u64 > file.size {
                    break Err(ApiError::BadRequest(format!(
                        "{} is larger than announced",
                        file.name
                    )));
                }
                if let Err(e) = out.write_all(&chunk).await {
                    break Err(ApiError::Internal(
                        anyhow::Error::from(e).context("cannot write the upload"),
                    ));
                }
                have += chunk.len() as u64;
            }
            Err(e) => break Err(ApiError::BadRequest(format!("the upload stopped: {e}"))),
        }
    };
    out.flush().await.map_err(anyhow::Error::from)?;
    result.map(|()| have)
}

/// Keeps the title's poster (an album's cover), as a JPEG.
pub async fn set_poster(state: &AppState, id: &str, bytes: Vec<u8>) -> Result<(), ApiError> {
    let (dir, manifest) = open(state, id).await?;
    if manifest.complete {
        return Err(ApiError::Conflict("this upload is finished".into()));
    }
    let jpeg = tokio::task::spawn_blocking(move || -> Result<Vec<u8>, ApiError> {
        let mut image = crate::api::avatars::decode(&bytes, "the poster")?;
        if image.width().max(image.height()) > POSTER_SIDE {
            image = image.resize(
                POSTER_SIDE,
                POSTER_SIDE,
                image::imageops::FilterType::CatmullRom,
            );
        }
        let mut jpeg = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 90)
            .encode_image(&image.to_rgb8())
            .map_err(|e| ApiError::Internal(e.into()))?;
        Ok(jpeg)
    })
    .await
    .map_err(anyhow::Error::from)??;
    tokio::fs::write(dir.join(POSTER), jpeg)
        .await
        .map_err(anyhow::Error::from)?;
    Ok(())
}

/// Stops an import and deletes what was uploaded.
pub async fn cancel(state: &AppState, id: &str) -> Result<(), ApiError> {
    let (dir, _) = match open(state, id).await {
        Err(ApiError::NotFound) if STATUS.lock().expect("status lock").remove(id).is_some() => {
            return Ok(());
        }
        other => other?,
    };
    let key = dir.file_name().unwrap_or_default().to_string_lossy();
    {
        let mut status = STATUS.lock().expect("status lock");
        if status
            .get(&*key)
            .is_some_and(|s| s.state == MediaImportState::Importing)
        {
            return Err(ApiError::Conflict(
                "it is being added to the library".into(),
            ));
        }
        status.remove(&*key);
    }
    tokio::fs::remove_dir_all(&dir)
        .await
        .map_err(anyhow::Error::from)?;
    Ok(())
}

/// Deletes the uploads nobody went on with for a week.
pub async fn clean(state: &AppState) -> Result<()> {
    let root = root(state).await?;
    tokio::task::spawn_blocking(move || {
        let Ok(entries) = std::fs::read_dir(&root) else {
            return;
        };
        for dir in entries.flatten().map(|e| e.path()) {
            if last_change(&dir).is_some_and(|t| t.elapsed().is_ok_and(|age| age > ABANDONED)) {
                match std::fs::remove_dir_all(&dir) {
                    Ok(()) => info!(path = %dir.display(), "abandoned upload deleted"),
                    Err(e) => warn!(path = %dir.display(), error = %e, "abandoned upload kept"),
                }
            }
        }
    })
    .await?;
    Ok(())
}

/// When anything in `dir` changed last (its own files, and those in its folders).
fn last_change(dir: &Path) -> Option<SystemTime> {
    let mut last = std::fs::metadata(dir).ok()?.modified().ok()?;
    let mut pending = vec![dir.to_path_buf()];
    while let Some(dir) = pending.pop() {
        for entry in std::fs::read_dir(dir).ok()?.flatten() {
            let meta = entry.metadata().ok()?;
            last = last.max(meta.modified().ok()?);
            if meta.is_dir() {
                pending.push(entry.path());
            }
        }
    }
    Some(last)
}

// ---- tags ----

fn read_tags(path: &Path) -> Option<MusicTags> {
    use lofty::prelude::{Accessor, ItemKey, TaggedFileExt};
    let file = lofty::read_from_path(path).ok()?;
    let tag = file.primary_tag().or_else(|| file.first_tag())?;
    let text = |t: Option<String>| t.map(|t| t.trim().to_owned()).filter(|t| !t.is_empty());
    Some(MusicTags {
        artist: text(tag.get_string(ItemKey::AlbumArtist).map(str::to_owned))
            .or_else(|| text(tag.artist().map(|a| a.to_string()))),
        album: text(tag.album().map(|a| a.to_string())),
        year: tag.date().map(|d| i64::from(d.year)),
        genre: text(tag.genre().map(|g| g.to_string())),
        disc: tag.disk().map(i64::from),
        track: tag.track().map(i64::from),
        title: text(tag.title().map(|t| t.to_string())),
    })
}

/// Writes the album into a track's tags, as the library groups music by them. The track's own
/// artist stays when it has one.
fn write_tags(path: &Path, album: &MusicTags, track: &FileInfo) -> Result<()> {
    use lofty::config::WriteOptions;
    use lofty::file::AudioFile;
    use lofty::prelude::{Accessor, ItemKey, TaggedFileExt};
    use lofty::tag::Tag;
    use lofty::tag::items::Timestamp;

    let mut file = lofty::read_from_path(path)?;
    if file.primary_tag().is_none() {
        let tag = match file.first_tag() {
            Some(other) => {
                let mut tag = other.clone();
                tag.re_map(file.primary_tag_type());
                tag
            }
            None => Tag::new(file.primary_tag_type()),
        };
        file.insert_tag(tag);
    }
    let tag = file.primary_tag_mut().context("no tag can be written")?;
    let number = |n: Option<i64>| n.and_then(|n| u32::try_from(n).ok());
    if let Some(artist) = &album.artist {
        tag.insert_text(ItemKey::AlbumArtist, artist.clone());
        if tag.artist().is_none_or(|a| a.trim().is_empty()) {
            tag.set_artist(artist.clone());
        }
    }
    if let Some(title) = &album.album {
        tag.set_album(title.clone());
    }
    if let Some(year) = album.year.and_then(|y| u16::try_from(y).ok()) {
        tag.set_date(Timestamp {
            year,
            ..Timestamp::default()
        });
    }
    if let Some(genre) = &album.genre {
        tag.set_genre(genre.clone());
    }
    if let Some(disc) = number(track.disc) {
        tag.set_disk(disc);
    }
    if let Some(n) = number(track.track) {
        tag.set_track(n);
    }
    if let Some(title) = &track.title {
        tag.set_title(title.clone());
    }
    file.save_to_path(path, WriteOptions::default())?;
    Ok(())
}

// ---- filing ----

/// Everything the filing needs, checked.
struct Plan {
    library: i64,
    kind: LibraryKind,
    title: import::Title,
    /// The provider's title to match it to.
    provider_id: Option<String>,
    /// By hand: what its NFO says.
    details: Option<Nfo>,
    /// For each media file, by its place in the list.
    files: HashMap<usize, FileInfo>,
}

fn item_kind(kind: LibraryKind) -> ItemKind {
    match kind {
        LibraryKind::Movies => ItemKind::Movie,
        LibraryKind::Shows => ItemKind::Show,
        LibraryKind::Music => ItemKind::Album,
        _ => ItemKind::Video,
    }
}

/// Checks what the upload is said to be, then files it in the background.
pub async fn finish(state: &AppState, id: &str, body: FinishImport) -> Result<(), ApiError> {
    let (dir, mut manifest) = open(state, id).await?;
    let id = dir
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    for n in 0..manifest.files.len() {
        if received(&dir, &manifest, n).await != manifest.files[n].size {
            return Err(ApiError::BadRequest(format!(
                "{} isn't all uploaded yet",
                manifest.files[n].name
            )));
        }
    }
    let plan = plan(state, &manifest, body).await?;
    {
        let mut status = STATUS.lock().expect("status lock");
        let now = status.entry(id.clone()).or_default();
        if now.state == MediaImportState::Importing {
            return Err(ApiError::Conflict(
                "it is being added to the library".into(),
            ));
        }
        *now = Status {
            state: MediaImportState::Importing,
            ..Status::default()
        };
    }
    if !manifest.complete {
        manifest.complete = true;
        if let Err(e) = save(&dir, &manifest).await {
            STATUS.lock().expect("status lock").remove(&id);
            return Err(e.into());
        }
    }
    let state = state.clone();
    tokio::spawn(async move {
        let ended = match file(&state, &dir, &manifest, plan).await {
            Ok(item) => {
                info!(import = id, item, "media imported");
                let _ = tokio::fs::remove_dir_all(&dir).await;
                Status {
                    state: MediaImportState::Done,
                    error: None,
                    item_id: Some(item),
                }
            }
            Err(e) => {
                let error = format!("{e:#}");
                warn!(import = id, error, "media import failed");
                Status {
                    state: MediaImportState::Failed,
                    error: Some(error),
                    item_id: None,
                }
            }
        };
        STATUS.lock().expect("status lock").insert(id, ended);
    });
    Ok(())
}

async fn plan(state: &AppState, manifest: &Manifest, body: FinishImport) -> Result<Plan, ApiError> {
    use crate::api::edits::{MAX_OVERVIEW, MAX_TEXT, text, words};
    let library = manifest.library_id;
    let kind = target_kind(state, library).await?;
    let bad = |message: &str| ApiError::BadRequest(message.to_owned());
    let optional = |name: &str, value: &Option<String>, max| -> Result<Option<String>, ApiError> {
        let value = text(name, value.as_deref().unwrap_or_default(), max, false)?;
        Ok(Some(value).filter(|v| !v.is_empty()))
    };

    let mut files = HashMap::new();
    for mut file in body.files {
        if file.file >= manifest.files.len() {
            return Err(bad("files: no such file"));
        }
        file.title = optional("title", &file.title, MAX_TEXT)?;
        for n in [file.season, file.episode, file.disc, file.track]
            .into_iter()
            .flatten()
        {
            if !(0..=9999).contains(&n) {
                return Err(bad("season, episode, disc and track must be 0 to 9999"));
            }
        }
        files.insert(file.file, file);
    }
    let media = media(kind, manifest);
    if kind == LibraryKind::Shows {
        let mut seen = HashSet::new();
        for n in &media {
            let name = &manifest.files[*n].name;
            let numbers = files
                .get(n)
                .and_then(|f| f.season.zip(f.episode))
                .ok_or_else(|| bad(&format!("{name} needs its season and episode numbers")))?;
            if !seen.insert(numbers) {
                return Err(bad(&format!(
                    "two files are season {}, episode {}",
                    numbers.0, numbers.1
                )));
            }
        }
    }
    let artist = optional("artist", &body.artist, MAX_TEXT)?;
    let word = match kind {
        LibraryKind::Shows => "show",
        LibraryKind::Music => "album",
        // Other videos have no template: only movies ask for one.
        _ => "movie",
    };
    let titled = |title, year, artist, ids, existing| import::Title {
        kind: word.into(),
        title,
        year,
        artist,
        ids,
        existing,
    };

    match (body.provider_id, body.item_id, body.details) {
        (Some(provider_id), None, None) => {
            let provider_id = provider_id.trim().to_owned();
            let (found, episodes) = provided(state, kind, &provider_id).await?;
            for file in files.values_mut() {
                if let Some(title) = file
                    .season
                    .zip(file.episode)
                    .and_then(|numbers| episodes.get(&numbers))
                {
                    file.title = Some(title.clone());
                }
            }
            let artist = found.artist.or(artist);
            if kind == LibraryKind::Music && artist.is_none() {
                return Err(bad("the album needs its artist"));
            }
            let here: Option<i64> = sqlx::query_scalar(
                "SELECT id FROM items WHERE library_id = ? AND kind = ? AND provider_id = ? ORDER BY id LIMIT 1",
            )
            .bind(library)
            .bind(item_kind(kind))
            .bind(&provider_id)
            .fetch_optional(&state.db)
            .await?;
            let existing = match here {
                Some(item) => copy::files_of(state, library, item).await?,
                None => Vec::new(),
            };
            Ok(Plan {
                library,
                kind,
                title: titled(
                    found.title,
                    found.year,
                    artist,
                    found.external_ids,
                    existing,
                ),
                provider_id: Some(provider_id),
                details: None,
                files,
            })
        }
        (None, Some(item), None) => {
            if !matches!(kind, LibraryKind::Shows | LibraryKind::Music) {
                return Err(bad("only a show or an album takes more files"));
            }
            type Row = (
                String,
                Option<i64>,
                Option<String>,
                sqlx::types::Json<std::collections::BTreeMap<String, String>>,
            );
            let row: Option<Row> = sqlx::query_as(
                "SELECT i.title, i.year, p.title, coalesce(i.external_ids, '{}') FROM items i
                 LEFT JOIN items p ON p.id = i.parent_id WHERE i.id = ? AND i.library_id = ? AND i.kind = ?",
            )
            .bind(item)
            .bind(library)
            .bind(item_kind(kind))
            .fetch_optional(&state.db)
            .await?;
            let (title, year, artist, ids) = row.ok_or(ApiError::NotFound)?;
            let existing = copy::files_of(state, library, item).await?;
            Ok(Plan {
                library,
                kind,
                title: titled(title, year, artist, ids.0, existing),
                provider_id: None,
                details: None,
                files,
            })
        }
        (None, None, Some(details)) => {
            let title = text("title", &details.title, MAX_TEXT, true)?;
            if details.year.is_some_and(|y| !(1800..=2200).contains(&y)) {
                return Err(bad("year must be 1800 to 2200"));
            }
            let date = optional("air_date", &details.air_date, MAX_TEXT)?;
            if date
                .as_deref()
                .is_some_and(|d| chrono::NaiveDate::parse_from_str(d, "%Y-%m-%d").is_err())
            {
                return Err(bad("air_date must be YYYY-MM-DD"));
            }
            if kind == LibraryKind::Music && artist.is_none() {
                return Err(bad("the album needs its artist"));
            }
            let nfo = Nfo {
                title: Some(title.clone()),
                year: details.year,
                date,
                plot: optional("overview", &details.overview, MAX_OVERVIEW)?,
                tagline: optional("tagline", &details.tagline, MAX_TEXT)?,
                genres: words("genres", &details.genres)?,
                studios: words("studios", &details.studios)?,
                ..Nfo::default()
            };
            taken(
                state,
                library,
                kind,
                &title,
                details.year,
                artist.as_deref(),
            )
            .await?;
            Ok(Plan {
                library,
                kind,
                title: titled(title, details.year, artist, Default::default(), Vec::new()),
                provider_id: None,
                details: Some(nfo),
                files,
            })
        }
        _ => Err(bad(
            "say what it is: provider_id, item_id or details, one of them",
        )),
    }
}

/// The places in the list of the media files, in order.
fn media(kind: LibraryKind, manifest: &Manifest) -> Vec<usize> {
    manifest
        .files
        .iter()
        .enumerate()
        .filter(|(_, f)| parse::is_media(kind, Path::new(&f.name), f.size))
        .map(|(n, _)| n)
        .collect()
}

/// Refuses a title described by hand that the library would take for one it has: the files would
/// join that one, and the description be lost.
async fn taken(
    state: &AppState,
    library: i64,
    kind: LibraryKind,
    title: &str,
    year: Option<i64>,
    artist: Option<&str>,
) -> Result<(), ApiError> {
    let key = parse::normalize(title);
    let found: Option<String> = match kind {
        LibraryKind::Movies => {
            sqlx::query_scalar(
                "SELECT title FROM items WHERE library_id = ? AND kind = 'movie' AND match_key = ?",
            )
            .bind(library)
            .bind(format!("{key}|{}", year.unwrap_or(0)))
            .fetch_optional(&state.db)
            .await?
        }
        LibraryKind::Shows => {
            sqlx::query_scalar(
                "SELECT title FROM items WHERE library_id = ? AND kind = 'show' AND match_key = ?",
            )
            .bind(library)
            .bind(key)
            .fetch_optional(&state.db)
            .await?
        }
        LibraryKind::Music => {
            sqlx::query_scalar(
                "SELECT i.title FROM items i JOIN items a ON a.id = i.parent_id
                 WHERE i.library_id = ? AND i.kind = 'album' AND i.match_key = ? AND a.match_key = ?",
            )
            .bind(library)
            .bind(key)
            .bind(parse::artist_key(artist.unwrap_or_default()))
            .fetch_optional(&state.db)
            .await?
        }
        // Each video is its own title, whatever its name.
        _ => None,
    };
    match found {
        Some(found) => Err(ApiError::Conflict(match kind {
            LibraryKind::Movies => {
                format!("{found} is already in this library: change the title or the year")
            }
            _ => format!("{found} is already in this library: add the files to it instead"),
        })),
        None => Ok(()),
    }
}

/// The provider's record of `provider_id`, and a show's episode titles.
async fn provided(
    state: &AppState,
    kind: LibraryKind,
    provider_id: &str,
) -> Result<(Matched, HashMap<(i64, i64), String>), ApiError> {
    let http = &state.metadata.http;
    let error = crate::api::wanted::provider_error;
    let mut episodes = HashMap::new();
    let found = match kind {
        LibraryKind::Movies => {
            let settings = metadata::provider_settings(&state.db).await?;
            let key = settings
                .tmdb_key
                .ok_or_else(|| ApiError::BadRequest("set a TMDB API key to match movies".into()))?;
            tmdb::movie(http, &key, &settings.language, provider_id)
                .await
                .map_err(error)?
        }
        LibraryKind::Shows => tvmaze::show(http, provider_id)
            .await
            .map_err(error)?
            .map(|found| {
                episodes = found
                    .episodes
                    .into_iter()
                    .map(|(numbers, e)| (numbers, e.title))
                    .collect();
                found.show
            }),
        LibraryKind::Music => {
            let id = uuid_like(provider_id)?;
            musicbrainz::album(http, id).await.map_err(error)?
        }
        _ => {
            return Err(ApiError::BadRequest(
                "videos of this library aren't matched: describe them".into(),
            ));
        }
    };
    let found = found.ok_or_else(|| {
        ApiError::BadRequest(format!("the provider does not know id {provider_id}"))
    })?;
    Ok((found, episodes))
}

/// A MusicBrainz id goes in the address asked for: nothing but an id's characters.
fn uuid_like(id: &str) -> Result<&str, ApiError> {
    if !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        Ok(id)
    } else {
        Err(ApiError::BadRequest("not a MusicBrainz id".into()))
    }
}

/// Files the upload in the library. Returns the title it became.
async fn file(state: &AppState, dir: &Path, manifest: &Manifest, plan: Plan) -> Result<i64> {
    let first = copy::first_folder(state, plan.library)
        .await?
        .context("the library has no folder any more")?;
    let first = Path::new(&first);
    let media = media(plan.kind, manifest);
    let poster = tokio::fs::read(dir.join(POSTER)).await.ok();

    if plan.kind == LibraryKind::Music {
        for n in &media {
            tag(dir, manifest, &plan, *n).await?;
        }
    }

    // The media, then what goes with it; the texts and pictures come first, so a scan that sees
    // the media sees them too.
    let mut placed: Vec<PathBuf> = Vec::new();
    let mut folders: BTreeSet<PathBuf> = BTreeSet::new();
    for (position, n) in media.iter().enumerate() {
        let source = place(dir, *n, &manifest.files[*n]);
        let info = plan.files.get(n).cloned().unwrap_or_default();
        let (folder, stem) = if plan.kind == LibraryKind::Other {
            let name = naming::sanitize(&match plan.title.year {
                Some(year) => format!("{} ({year})", plan.title.title),
                None => plan.title.title.clone(),
            });
            (
                import::existing_case(&state.shares, first, &name).await,
                name,
            )
        } else {
            let episode = info
                .season
                .zip(info.episode)
                .map(|e| (e, info.title.clone()));
            import::name_in_library(
                state,
                plan.library,
                first,
                &plan.title,
                &source,
                position as i64 + 1,
                episode.filter(|_| plan.kind == LibraryKind::Shows),
            )
            .await?
        };
        let name = format!("{stem}.{}", extension(&manifest.files[*n].name));
        let size = tokio::fs::metadata(&source).await?.len();
        let target = import::free_name(&state.shares, &folder, &name, size).await?;
        let stem = parse::stem(&target).to_owned();
        beside(state, &plan, &info, &folder, &stem, poster.as_deref()).await?;
        let name = target.file_name().unwrap_or_default().to_string_lossy();
        let (path, _) = import::put(&state.shares, &source, &folder, &name).await?;

        // Subtitles and lyrics named after it.
        let own = parse::stem(Path::new(&manifest.files[*n].name)).to_owned();
        for (m, other) in manifest.files.iter().enumerate() {
            if media.contains(&m) || is_cover(&other.name) {
                continue;
            }
            let rest = match parse::after_stem(&other.name, &own) {
                Some(rest) => rest.to_owned(),
                // With a single video, they can only be its own.
                None if media.len() == 1 => format!(".{}", other.name),
                None => continue,
            };
            let from = place(dir, m, other);
            import::put(&state.shares, &from, &folder, &format!("{stem}{rest}")).await?;
        }
        folders.insert(folder);
        placed.push(path);
    }
    if plan.kind == LibraryKind::Music && poster.is_none() {
        for (n, cover) in manifest.files.iter().enumerate() {
            if !is_cover(&cover.name) {
                continue;
            }
            let bytes = tokio::fs::read(place(dir, n, cover)).await?;
            for folder in &folders {
                let name = format!("cover.{}", extension(&cover.name));
                write_new(state, &folder.join(name), &bytes).await?;
            }
            break;
        }
    }

    state
        .scanner
        .scan_dirs(plan.library, folders.into_iter().collect())
        .await?;
    let mut item = 0;
    for path in &placed {
        let found: Option<i64> =
            sqlx::query_scalar("SELECT item_id FROM media_files WHERE library_id = ? AND path = ?")
                .bind(plan.library)
                .bind(path.to_string_lossy())
                .fetch_optional(&state.db)
                .await?;
        let found =
            found.with_context(|| format!("the library didn't recognize {}", path.display()))?;
        if item == 0 {
            item = found;
        }
    }
    // From the episode or the track up to the show or the album.
    let up = match plan.kind {
        LibraryKind::Shows => 2,
        LibraryKind::Music => 1,
        _ => 0,
    };
    for _ in 0..up {
        item = sqlx::query_scalar::<_, Option<i64>>("SELECT parent_id FROM items WHERE id = ?")
            .bind(item)
            .fetch_one(&state.db)
            .await?
            .context("the file has no title above it")?;
    }
    if let Some(provider_id) = &plan.provider_id {
        // The scan's own matching may have guessed; the admin's choice is the one kept.
        if !state
            .metadata
            .match_exact(item, item_kind(plan.kind), provider_id)
            .await?
        {
            bail!("the provider does not know id {provider_id}");
        }
        state.metadata.save_fix(item).await?;
    }
    state.metadata.request();
    state.analysis.request();
    Ok(item)
}

async fn tag(dir: &Path, manifest: &Manifest, plan: &Plan, n: usize) -> Result<()> {
    let path = place(dir, n, &manifest.files[n]);
    let track = plan.files.get(&n).cloned().unwrap_or_default();
    let album = MusicTags {
        artist: plan.title.artist.clone(),
        album: Some(plan.title.title.clone()),
        year: plan.title.year,
        genre: plan
            .details
            .as_ref()
            .filter(|d| !d.genres.is_empty())
            .map(|d| d.genres.join("; ")),
        ..MusicTags::default()
    };
    let written = tokio::task::spawn_blocking(move || write_tags(&path, &album, &track)).await?;
    // A format whose tags can't be written: its folders then say the artist and the album.
    if let Err(e) = written {
        warn!(file = manifest.files[n].name, error = %e, "tags not written");
    }
    Ok(())
}

/// Writes what describes a title next to where its file `stem` goes in `folder`: its NFO when it
/// was described by hand, and its poster. What is there already stays.
async fn beside(
    state: &AppState,
    plan: &Plan,
    info: &FileInfo,
    folder: &Path,
    stem: &str,
    poster: Option<&[u8]>,
) -> Result<()> {
    let own = |suffix: &str| folder.join(format!("{stem}{suffix}"));
    // Where the scanner looks for a show's own files.
    let show = match folder.parent() {
        Some(parent)
            if folder
                .file_name()
                .is_some_and(|n| parse::is_season_folder(&n.to_string_lossy())) =>
        {
            parent.to_path_buf()
        }
        _ => folder.to_path_buf(),
    };
    let (text, picture, root) = match plan.kind {
        LibraryKind::Shows => (show.join("tvshow.nfo"), show.join("poster.jpg"), "tvshow"),
        LibraryKind::Music => (folder.join("album.nfo"), folder.join("cover.jpg"), "album"),
        LibraryKind::Movies => (own(".nfo"), own("-poster.jpg"), "movie"),
        _ => (own(".nfo"), own("-poster.jpg"), "musicvideo"),
    };
    if let Some(details) = &plan.details {
        let more: Vec<(&str, String)> = plan
            .title
            .artist
            .iter()
            .filter(|_| plan.kind == LibraryKind::Music)
            .map(|a| ("artist", a.clone()))
            .collect();
        write_new(state, &text, nfo::write(root, details, &more).as_bytes()).await?;
    }
    // An episode no provider names keeps the title typed for it.
    if plan.kind == LibraryKind::Shows
        && plan.provider_id.is_none()
        && let (Some(title), Some(season), Some(episode)) = (&info.title, info.season, info.episode)
    {
        let nfo = Nfo {
            title: Some(title.clone()),
            ..Nfo::default()
        };
        let numbers = [
            ("season", season.to_string()),
            ("episode", episode.to_string()),
        ];
        let xml = nfo::write("episodedetails", &nfo, &numbers);
        write_new(state, &own(".nfo"), xml.as_bytes()).await?;
    }
    if let Some(poster) = poster {
        write_new(state, &picture, poster).await?;
    }
    Ok(())
}

/// Writes a file unless there is one.
async fn write_new(state: &AppState, path: &Path, bytes: &[u8]) -> Result<()> {
    let text = path.to_string_lossy();
    if state.shares.exists(&text).await {
        return Ok(());
    }
    state
        .shares
        .create_dir_all(&crate::share::parent(&text))
        .await
        .with_context(|| format!("cannot create the folder of {text}"))?;
    state
        .shares
        .write(&text, bytes)
        .await
        .map_err(|e| anyhow!(e).context(format!("cannot write {text}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uploaded_names_stay_in_their_folder() {
        for (sent, kept) in [
            ("../../etc/Film.mkv", "Film.mkv"),
            ("C:\\Movies\\Film.mkv", "Film.mkv"),
            ("/abs/Film.en.srt", "Film.en.srt"),
        ] {
            assert_eq!(copy::plain(sent), kept);
        }
        for odd in ["..", "../", ".mkv", ""] {
            let name = copy::plain(odd);
            assert!(
                !name.starts_with("..") && !name.contains('/'),
                "{odd}: {name}"
            );
        }
    }

    #[test]
    fn what_goes_along_depends_on_the_library() {
        assert!(goes_along(LibraryKind::Movies, "Film.en.srt"));
        assert!(!goes_along(LibraryKind::Movies, "cover.jpg"));
        assert!(goes_along(LibraryKind::Music, "Cover.JPG"));
        assert!(goes_along(LibraryKind::Music, "01 Song.lrc"));
        assert!(!goes_along(LibraryKind::Music, "holiday.jpg"));
        assert!(!goes_along(LibraryKind::Shows, "run.exe"));
    }
}
