//! Downloading from a linked server: what it shares and this server lacks, copied into a library
//! here, named and filed as an import is. The file joins the title already shown, so favorites,
//! playlists and history stay, and the title stays when the link goes.
//!
//! One file at a time, into the downloads folder first (a cut or a restart goes on from there).

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use anyhow::{Context, anyhow};
use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::types::Json as DbJson;
use tokio::io::AsyncWriteExt;
use utoipa::ToSchema;

use super::{CallError, Link, get, link};
use crate::AppState;
use crate::acquire::{import, monitor, naming, torrents};
use crate::auth::NOW;
use crate::error::ApiError;
use crate::library::{ItemKind, LibraryKind, parse, scan};

/// A server that stops sending for this long is out of reach.
const SILENCE: Duration = Duration::from_secs(60);
/// How often the progress is saved, and a pause or a removal noticed.
const SAVE_EVERY: Duration = Duration::from_secs(1);
/// Files taken beside a media file (subtitles, lyrics, covers), and how large one may be.
const MAX_BESIDE: usize = 40;
const MAX_BESIDE_SIZE: i64 = 64 << 20;

/// A file a linked server gives: the media file, and those that go with it.
#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct SharedFile {
    /// Its name, without its folder.
    pub name: String,
    pub size: i64,
    /// Subtitles, lyrics and covers beside it.
    pub beside: Vec<BesideFile>,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct BesideFile {
    pub name: String,
    pub size: i64,
}

/// Whether row `item` (an SQL id) has a file on a linked server that lets this one download it, and
/// none here.
fn lacking(item: &str) -> String {
    format!(
        "EXISTS (SELECT 1 FROM linked_sources ls JOIN links lk ON lk.id = ls.link_id
                 JOIN link_libraries lb ON lb.id = ls.link_library_id
                 WHERE ls.item_id = {item} AND lk.can_copy = 1 AND lk.status != 'removed' AND lb.target_library_id IS NOT NULL
                   AND NOT EXISTS (SELECT 1 FROM media_files o WHERE o.item_id = ls.item_id)
                   AND NOT EXISTS ({COPIED}))"
    )
}

/// The download that already brought linked source `ls`, its file still here: a title shown in a
/// library of the link's own stays there without one.
const COPIED: &str = "SELECT 1 FROM linked_copy_files cf JOIN media_files cm ON cm.path = cf.path
     WHERE cf.link_id = ls.link_id AND cf.remote_file_id = ls.remote_file_id";

/// `Item::can_copy` of the row `i` for the user bound as `?1`: an admin, and the item or something in
/// it is on a linked server that allows it and not here.
pub fn can_copy() -> String {
    format!(
        "(EXISTS (SELECT 1 FROM links WHERE can_copy = 1 AND status != 'removed')
          AND EXISTS (SELECT 1 FROM users u WHERE u.id = ?1 AND u.role IN ('owner', 'admin'))
          AND ({} OR EXISTS (SELECT 1 FROM items c WHERE c.parent_id = i.id
                AND ({} OR EXISTS (SELECT 1 FROM items g WHERE g.parent_id = c.id AND {})))))",
        lacking("i.id"),
        lacking("c.id"),
        lacking("g.id"),
    )
}

/// A file to download.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Missing {
    pub item_id: i64,
    pub link_id: i64,
    pub server_name: String,
    pub remote_file_id: i64,
    pub size: i64,
}

/// What `item` (and what's in it) lacks here and a linked server gives, in order: one file each, the
/// best one, from a server that answers first. Not what is being downloaded already.
pub async fn missing(state: &AppState, item: i64) -> Result<Vec<Missing>, ApiError> {
    let rows: Vec<Missing> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "WITH RECURSIVE tree(id) AS (
             SELECT ?1 UNION ALL SELECT i.id FROM items i JOIN tree t ON i.parent_id = t.id)
         SELECT i.id AS item_id, ls.link_id, lk.server_name, ls.remote_file_id, ls.size
         FROM tree t JOIN items i ON i.id = t.id LEFT JOIN items p ON p.id = i.parent_id
         JOIN linked_sources ls ON ls.item_id = i.id JOIN links lk ON lk.id = ls.link_id
         JOIN link_libraries lb ON lb.id = ls.link_library_id
         WHERE lk.can_copy = 1 AND lk.status != 'removed' AND lb.target_library_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM media_files o WHERE o.item_id = i.id)
           AND NOT EXISTS ({COPIED})
           AND NOT EXISTS (SELECT 1 FROM linked_copy_files f JOIN linked_copies c ON c.id = f.copy_id
                           WHERE f.item_id = i.id AND c.state != 'done')
         ORDER BY coalesce(p.year, 0), p.sort_title, coalesce(p.index_number, 0), p.id,
                  coalesce(i.index_number, 0), i.id,
                  lk.status = 'active' DESC, coalesce(ls.height, 0) DESC, ls.hdr DESC, ls.size DESC, ls.id"
    )))
    .bind(item)
    .fetch_all(&state.db)
    .await?;
    let mut seen = HashSet::new();
    Ok(rows
        .into_iter()
        .filter(|f| seen.insert(f.item_id))
        .collect())
}

/// Starts downloading `files` of `item` into `library`. Returns the download's id.
pub async fn start(
    state: &AppState,
    item: i64,
    title: &str,
    library: i64,
    files: &[Missing],
) -> Result<i64, ApiError> {
    let mut tx = crate::db::begin_write(&state.db).await?;
    let id: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO linked_copies (item_id, title, library_id, created_at) VALUES (?, ?, ?, {NOW}) RETURNING id"
    )))
    .bind(item)
    .bind(title)
    .bind(library)
    .fetch_one(&mut *tx)
    .await?;
    for file in files {
        sqlx::query(
            "INSERT INTO linked_copy_files (copy_id, item_id, link_id, server_name, remote_file_id, size)
             VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(id)
        .bind(file.item_id)
        .bind(file.link_id)
        .bind(&file.server_name)
        .bind(file.remote_file_id)
        .bind(file.size)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    changed(state, id);
    kick(state);
    Ok(id)
}

/// Tells the apps download `id` moved (the Downloads page follows `download.*`).
pub fn changed(state: &AppState, id: i64) {
    state.events.publish("download.linked", json!({ "id": id }));
}

/// Cancels download `id`, or takes it off the list. What is in the library stays, and its rows too:
/// they say what was downloaded ([`COPIED`]).
pub async fn remove(state: &AppState, id: i64) -> Result<(), ApiError> {
    let mut tx = crate::db::begin_write(&state.db).await?;
    let running: bool =
        sqlx::query_scalar("SELECT state = 'running' FROM linked_copies WHERE id = ?")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    for sql in [
        "DELETE FROM linked_copy_files WHERE copy_id = ? AND path IS NULL",
        "UPDATE linked_copies SET state = 'done', hidden = 1 WHERE id = ?",
        "DELETE FROM linked_copies WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM linked_copy_files WHERE copy_id = ?1)",
    ] {
        sqlx::query(sql).bind(id).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    // A running one's files go when its worker stops.
    if !running {
        let _ = tokio::fs::remove_dir_all(staging(state, id).await?).await;
    }
    changed(state, id);
    Ok(())
}

/// At startup: what was running goes on.
pub fn resume(state: AppState) {
    tokio::spawn(async move {
        let _ = sqlx::query("UPDATE linked_copies SET state = 'queued' WHERE state = 'running'")
            .execute(&state.db)
            .await;
        kick(&state);
    });
}

/// Link `id` answers: the downloads that waited for it go on.
pub(super) async fn reachable(state: &AppState, id: i64) -> Result<(), ApiError> {
    let woken = sqlx::query(
        "UPDATE linked_copies SET state = 'queued', error = NULL WHERE state = 'waiting'
           AND id IN (SELECT copy_id FROM linked_copy_files WHERE link_id = ? AND path IS NULL)",
    )
    .bind(id)
    .execute(&state.db)
    .await?
    .rows_affected();
    if woken > 0 {
        kick(state);
    }
    Ok(())
}

/// Link `id` ended: the downloads that waited for it won't go on. One that runs finds out by itself.
pub(super) async fn unlinked(state: &AppState, id: i64) -> Result<(), ApiError> {
    sqlx::query(
        "UPDATE linked_copies SET state = 'failed',
            error = (SELECT server_name FROM links WHERE id = ?1) || ' isn''t linked any more'
         WHERE state IN ('queued', 'waiting', 'paused')
           AND id IN (SELECT copy_id FROM linked_copy_files WHERE link_id = ?1 AND path IS NULL)",
    )
    .bind(id)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// Servers (by key: tests run several) whose worker runs, and whether it was asked again since.
static WORKING: LazyLock<Mutex<HashMap<String, bool>>> = LazyLock::new(Default::default);

/// Has the worker look for what's queued.
pub fn kick(state: &AppState) {
    let key = state.identity.public_key.clone();
    if let Some(again) = WORKING.lock().expect("copies").get_mut(&key) {
        *again = true;
        return;
    }
    WORKING.lock().expect("copies").insert(key.clone(), false);
    let state = state.clone();
    tokio::spawn(async move {
        loop {
            while let Ok(Some(id)) = next(&state).await {
                if let Err(e) = run(&state, id).await {
                    tracing::warn!(copy = id, error = %format!("{e:#}"), "download from a linked server failed");
                    let _ = set_state(&state, id, "failed", Some(&format!("{e:#}"))).await;
                }
            }
            let mut working = WORKING.lock().expect("copies");
            if working.insert(key.clone(), false) != Some(true) {
                working.remove(&key);
                return;
            }
        }
    });
}

/// Takes the oldest queued download.
async fn next(state: &AppState) -> sqlx::Result<Option<i64>> {
    sqlx::query_scalar(
        "UPDATE linked_copies SET state = 'running', error = NULL
         WHERE id = (SELECT id FROM linked_copies WHERE state = 'queued' ORDER BY id LIMIT 1) RETURNING id",
    )
    .fetch_optional(&state.db)
    .await
}

/// Where a running download goes, unless it was paused or removed meanwhile.
async fn set_state(state: &AppState, id: i64, to: &str, error: Option<&str>) -> sqlx::Result<()> {
    sqlx::query("UPDATE linked_copies SET state = ?, error = ? WHERE id = ? AND state = 'running'")
        .bind(to)
        .bind(error)
        .bind(id)
        .execute(&state.db)
        .await?;
    changed(state, id);
    Ok(())
}

async fn is_running(state: &AppState, id: i64) -> sqlx::Result<bool> {
    Ok(
        sqlx::query_scalar::<_, String>("SELECT state FROM linked_copies WHERE id = ?")
            .bind(id)
            .fetch_optional(&state.db)
            .await?
            .as_deref()
            == Some("running"),
    )
}

/// Why a file didn't come.
enum Stop {
    /// Paused or removed.
    Asked,
    /// Its server is out of reach: tried again once it answers.
    Waiting(String),
    Failed(anyhow::Error),
}

impl<E: Into<anyhow::Error>> From<E> for Stop {
    fn from(e: E) -> Self {
        Self::Failed(e.into())
    }
}

/// The folder download `id`'s files arrive in.
pub async fn staging(state: &AppState, id: i64) -> anyhow::Result<PathBuf> {
    let settings = torrents::settings(&state.db, &state.data_dir).await?;
    Ok(Path::new(&settings.folder)
        .join(".linked")
        .join(id.to_string()))
}

#[derive(sqlx::FromRow)]
struct FileRow {
    id: i64,
    item_id: Option<i64>,
    link_id: Option<i64>,
    server_name: String,
    remote_file_id: i64,
}

async fn run(state: &AppState, id: i64) -> anyhow::Result<()> {
    changed(state, id);
    let library: i64 = sqlx::query_scalar("SELECT library_id FROM linked_copies WHERE id = ?")
        .bind(id)
        .fetch_one(&state.db)
        .await?;
    let files: Vec<FileRow> = sqlx::query_as(
        "SELECT id, item_id, link_id, server_name, remote_file_id FROM linked_copy_files
         WHERE copy_id = ? AND path IS NULL ORDER BY id",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    let staging = staging(state, id).await?;
    let room = room(state, id, library, &staging).await;
    let mut added = Vec::new();
    let mut stop = room.err().map(Stop::Failed);
    for file in files {
        if stop.is_some() {
            break;
        }
        match copy_file(state, id, library, &staging, &file).await {
            Ok(done) => added.push(done),
            Err(why) => stop = Some(why),
        }
    }
    // What came is in the library, even when the rest didn't.
    if !added.is_empty() {
        settle(state, library, added).await?;
    }
    match stop {
        None => {
            let _ = tokio::fs::remove_dir_all(&staging).await;
            set_state(state, id, "done", None).await?;
        }
        Some(Stop::Waiting(error)) => set_state(state, id, "waiting", Some(&error)).await?,
        Some(Stop::Failed(error)) => return Err(error),
        Some(Stop::Asked) => {
            let removed: bool = sqlx::query_scalar(
                "SELECT NOT EXISTS (SELECT 1 FROM linked_copies WHERE id = ? AND hidden = 0)",
            )
            .bind(id)
            .fetch_one(&state.db)
            .await?;
            if removed {
                let _ = tokio::fs::remove_dir_all(&staging).await;
            }
            changed(state, id);
        }
    }
    Ok(())
}

/// Whether what's left of download `id` fits: where it arrives, and in the library.
async fn room(state: &AppState, id: i64, library: i64, staging: &Path) -> anyhow::Result<()> {
    let left: i64 = sqlx::query_scalar(
        "SELECT coalesce(sum(size - received), 0) FROM linked_copy_files WHERE copy_id = ? AND path IS NULL",
    )
    .bind(id)
    .fetch_one(&state.db)
    .await?;
    tokio::fs::create_dir_all(staging)
        .await
        .with_context(|| format!("cannot create {}", staging.display()))?;
    let folder = first_folder(state, library)
        .await?
        .context("the library has no folder any more")?;
    for (path, what) in [
        (staging.to_string_lossy().into_owned(), "downloads folder"),
        (folder, "library's folder"),
    ] {
        // A disk that doesn't say is tried.
        if let Ok((_, free)) = state.shares.space(&path).await
            && (free as i64) < left
        {
            return Err(anyhow!(
                "not enough room on the {what}'s disk: {:.1} GB needed, {:.1} GB free",
                left as f64 / 1e9,
                free as f64 / 1e9
            ));
        }
    }
    Ok(())
}

/// The folder a library's new titles go in.
pub async fn first_folder(state: &AppState, library: i64) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar("SELECT path FROM library_folders WHERE library_id = ? ORDER BY id LIMIT 1")
        .bind(library)
        .fetch_optional(&state.db)
        .await
}

/// A file now in the library: where, and the item it is of.
struct Added {
    path: PathBuf,
    item: i64,
}

async fn copy_file(
    state: &AppState,
    copy: i64,
    library: i64,
    staging: &Path,
    file: &FileRow,
) -> Result<Added, Stop> {
    let server = &file.server_name;
    let item = file
        .item_id
        .ok_or_else(|| anyhow!("{server} no longer shares this title"))?;
    let from = match file.link_id {
        Some(id) => link(state, id).await?,
        None => None,
    }
    .filter(|l| l.status != "removed")
    .ok_or_else(|| anyhow!("{server} isn't linked any more"))?;
    let base = format!("/api/v1/federation/files/{}", file.remote_file_id);
    let shared: SharedFile = get(state, &from, &base).await.map_err(|e| why(server, e))?;
    let kind: LibraryKind = sqlx::query_scalar("SELECT kind FROM libraries WHERE id = ?")
        .bind(library)
        .fetch_one(&state.db)
        .await?;
    // Its names come from the other server: one name, never a path, and only of media.
    let name = plain(&shared.name);
    if shared.size <= 0 || !parse::is_media(kind, Path::new(&name), shared.size as u64) {
        return Err(anyhow!("{server} gave {name}, which isn't a media file").into());
    }
    let dir = staging.join(file.id.to_string());
    tokio::fs::create_dir_all(&dir).await?;
    let media = dir.join(&name);
    fetch(
        state,
        &from,
        &format!("{base}/0"),
        &media,
        shared.size,
        Some((copy, file.id)),
    )
    .await?;

    let naming = naming_of(state, library, item, kind).await?;
    let (folder, stem) = match naming {
        Some((title, position, episode)) => {
            let first = first_folder(state, library)
                .await?
                .context("the library has no folder any more")?;
            import::name_in_library(
                state,
                library,
                Path::new(&first),
                &title,
                &media,
                position,
                episode,
            )
            .await?
        }
        None => video_place(state, library, item, &name).await?,
    };
    let extension = media
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();

    // Until the file is on its title, a scan would make another one of it.
    let hold = state.scanner.hold(library).await;
    let (path, _) = import::put(
        &state.shares,
        &media,
        &folder,
        &format!("{stem}{extension}"),
    )
    .await?;
    attach(state, library, item, kind, &path).await?;
    record(state, library, item, &path).await?;
    drop(hold);
    sqlx::query("UPDATE linked_copy_files SET path = ?, received = size WHERE id = ?")
        .bind(path.to_string_lossy())
        .bind(file.id)
        .execute(&state.db)
        .await?;

    // What goes with it is worth having, but its absence doesn't undo the file.
    let placed_stem = parse::stem(&path).to_owned();
    for (n, beside) in shared.beside.iter().enumerate().take(MAX_BESIDE) {
        let Some(name) = beside_name(&shared.name, &beside.name, &placed_stem) else {
            continue;
        };
        let there = folder.join(&name).to_string_lossy().into_owned();
        let cover = !name.starts_with(&placed_stem);
        if !(1..=MAX_BESIDE_SIZE).contains(&beside.size)
            || state.shares.exists(&there).await
            || cover && has_cover(state, &folder).await
        {
            continue;
        }
        let part = dir.join(format!("beside-{n}"));
        match fetch(
            state,
            &from,
            &format!("{base}/{}", n + 1),
            &part,
            beside.size,
            None,
        )
        .await
        {
            Ok(()) => {
                if let Err(e) = import::put(&state.shares, &part, &folder, &name).await {
                    tracing::warn!(name, error = %format!("{e:#}"), "file beside a download not kept");
                }
            }
            Err(_) => tracing::warn!(name, server, "file beside a download not fetched"),
        }
    }
    let _ = tokio::fs::remove_dir_all(&dir).await;
    changed(state, copy);
    Ok(Added { path, item })
}

/// Whether an album's folder has a cover already.
async fn has_cover(state: &AppState, folder: &Path) -> bool {
    let files = state.shares.list(&folder.to_string_lossy()).await;
    files.unwrap_or_default().iter().any(|(name, _)| {
        name.to_lowercase()
            .rsplit_once('.')
            .is_some_and(|(head, extension)| {
                import::COVER_NAMES.contains(&head) && import::COVER_EXTENSIONS.contains(&extension)
            })
    })
}

fn why(server: &str, e: CallError) -> Stop {
    match e {
        CallError::Unreachable(_) => Stop::Waiting(format!("{server} can't be reached now")),
        CallError::Refused(StatusCode::FORBIDDEN | StatusCode::UNAUTHORIZED, _) => Stop::Failed(
            anyhow!("{server} doesn't let this server download its files"),
        ),
        CallError::Refused(StatusCode::NOT_FOUND, _) => {
            Stop::Failed(anyhow!("{server} no longer shares this file"))
        }
        CallError::Refused(status, detail) => {
            Stop::Failed(anyhow!("{server} refused: {detail} ({status})"))
        }
    }
}

/// The last part of a name from another server, safe as a file's name here.
pub(crate) fn plain(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or_default();
    let path = Path::new(last);
    let extension: String = path
        .extension()
        .map(|e| e.to_string_lossy().into_owned())
        .unwrap_or_default()
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(8)
        .collect();
    format!("{}.{extension}", naming::sanitize(parse::stem(path)))
}

/// The name here of a file beside `media`: a cover keeps its own; subtitles and lyrics follow the
/// media file's (`stem`). `None` for anything else.
fn beside_name(media: &str, name: &str, stem: &str) -> Option<String> {
    let lower = name.to_lowercase();
    let (head, extension) = lower.rsplit_once('.')?;
    if import::COVER_NAMES.contains(&head) && import::COVER_EXTENSIONS.contains(&extension) {
        return Some(lower);
    }
    if !import::SUBTITLE_EXTENSIONS.contains(&extension) && extension != "lrc" {
        return None;
    }
    let rest = parse::after_stem(name, parse::stem(Path::new(media)))?;
    (!rest.contains(['/', '\\'])).then(|| format!("{stem}{rest}"))
}

/// Downloads `path` of the linked server into `to`, from where it stopped. `progress`: the download
/// and its file, whose progress is saved, and which a pause stops.
async fn fetch(
    state: &AppState,
    from: &Link,
    path: &str,
    to: &Path,
    size: i64,
    progress: Option<(i64, i64)>,
) -> Result<(), Stop> {
    let mut have = tokio::fs::metadata(to).await.map_or(0, |m| m.len() as i64);
    if have == size {
        return Ok(());
    }
    if have > size {
        have = 0;
    }
    let waiting = || Stop::Waiting(format!("{} can't be reached now", from.server_name));
    let request = Request::get(path)
        .header(header::AUTHORIZATION, format!("Bearer {}", from.token))
        .header(header::RANGE, format!("bytes={have}-"))
        .body(Body::empty())?;
    let node = crate::remote::node_id(&from.server_key)?;
    let response = tokio::time::timeout(SILENCE, state.remote.request(node, request))
        .await
        .map_err(|_| waiting())?
        .map_err(|_| waiting())?;
    let mut file = match response.status() {
        StatusCode::PARTIAL_CONTENT => {
            tokio::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(to)
                .await?
        }
        // The whole of it, whatever was asked.
        StatusCode::OK => {
            have = 0;
            tokio::fs::File::create(to).await?
        }
        status => {
            return Err(why(
                &from.server_name,
                CallError::Refused(status, String::new()),
            ));
        }
    };
    let mut body = Body::new(response.into_body()).into_data_stream();
    let mut saved = Instant::now();
    loop {
        let next = tokio::time::timeout(SILENCE, body.next())
            .await
            .map_err(|_| waiting())?;
        let Some(data) = next else { break };
        let data = data.map_err(|_| waiting())?;
        have += data.len() as i64;
        if have > size {
            drop(file);
            tokio::fs::remove_file(to).await?;
            return Err(anyhow!(
                "{}'s file changed while it was downloaded: try again",
                from.server_name
            )
            .into());
        }
        file.write_all(&data)
            .await
            .context("cannot write to the downloads folder")?;
        if let Some((copy, id)) = progress
            && saved.elapsed() >= SAVE_EVERY
        {
            saved = Instant::now();
            sqlx::query("UPDATE linked_copy_files SET received = ? WHERE id = ?")
                .bind(have)
                .bind(id)
                .execute(&state.db)
                .await?;
            if !is_running(state, copy).await? {
                file.flush().await?;
                return Err(Stop::Asked);
            }
            changed(state, copy);
        }
    }
    file.flush().await?;
    if have < size {
        // Cut short: it goes on from here.
        return Err(waiting());
    }
    // A short file ends before the first save.
    if let Some((copy, _)) = progress
        && !is_running(state, copy).await?
    {
        return Err(Stop::Asked);
    }
    Ok(())
}

#[derive(sqlx::FromRow)]
struct Named {
    kind: ItemKind,
    title: String,
    year: Option<i64>,
    index_number: Option<i64>,
    parent_id: Option<i64>,
    external_ids: DbJson<BTreeMap<String, String>>,
}

async fn named(state: &AppState, id: i64) -> sqlx::Result<Named> {
    sqlx::query_as(
        "SELECT kind, title, year, index_number, parent_id, coalesce(external_ids, '{}') AS external_ids
         FROM items WHERE id = ?",
    )
    .bind(id)
    .fetch_one(&state.db)
    .await
}

/// A title as an import names it, a track's number, and an episode's (with its title).
type Naming = (import::Title, i64, Option<((i64, i64), Option<String>)>);

/// How `item` is named in `library`; `None` for other videos, which have no template.
async fn naming_of(
    state: &AppState,
    library: i64,
    item: i64,
    kind: LibraryKind,
) -> anyhow::Result<Option<Naming>> {
    let leaf = named(state, item).await?;
    if !matches!(
        kind,
        LibraryKind::Movies | LibraryKind::Shows | LibraryKind::Music
    ) {
        return Ok(None);
    }
    let parent = match leaf.parent_id {
        Some(id) => Some((id, named(state, id).await?)),
        None => None,
    };
    let top = match parent.as_ref().and_then(|(_, p)| p.parent_id) {
        Some(id) => Some((id, named(state, id).await?)),
        None => None,
    };
    let title = |from: Named, kind: &str, artist, existing| import::Title {
        kind: kind.into(),
        title: from.title,
        year: from.year,
        artist,
        ids: from.external_ids.0,
        existing,
    };
    Ok(Some(match (leaf.kind, parent, top) {
        (ItemKind::Movie, _, _) => {
            let existing = files_of(state, library, item).await?;
            (title(leaf, "movie", None, existing), 1, None)
        }
        (ItemKind::Episode, Some((_, season)), Some((id, show))) => {
            let numbers = season
                .index_number
                .zip(leaf.index_number)
                .context("the episode has no number")?;
            let existing = files_of(state, library, id).await?;
            (
                title(show, "show", None, existing),
                1,
                Some((numbers, Some(leaf.title))),
            )
        }
        (ItemKind::Track, Some((id, album)), Some((_, artist))) => {
            let existing = files_of(state, library, id).await?;
            (
                title(album, "album", Some(artist.title), existing),
                leaf.index_number.unwrap_or(1),
                None,
            )
        }
        _ => return Err(anyhow!("this title can't be filed in that library")),
    }))
}

/// The files `item` and what's in it have in `library`: path, library folder, season.
pub(crate) async fn files_of(
    state: &AppState,
    library: i64,
    item: i64,
) -> sqlx::Result<Vec<(String, String, Option<i64>)>> {
    sqlx::query_as(
        "WITH RECURSIVE tree(id) AS (
             SELECT ?1 UNION ALL SELECT i.id FROM items i JOIN tree t ON i.parent_id = t.id)
         SELECT f.path, lf.path, p.index_number FROM tree t JOIN items i ON i.id = t.id
         JOIN media_files f ON f.item_id = i.id JOIN library_folders lf ON lf.id = f.folder_id
         LEFT JOIN items p ON p.id = i.parent_id AND p.kind = 'season'
         WHERE f.library_id = ?2 ORDER BY f.id",
    )
    .bind(item)
    .bind(library)
    .fetch_all(&state.db)
    .await
}

/// Another video's place: a folder of its title, under its own name.
async fn video_place(
    state: &AppState,
    library: i64,
    item: i64,
    name: &str,
) -> anyhow::Result<(PathBuf, String)> {
    let title = named(state, item).await?.title;
    let first = first_folder(state, library)
        .await?
        .context("the library has no folder any more")?;
    Ok((
        Path::new(&first).join(naming::sanitize(&title)),
        parse::stem(Path::new(name)).to_owned(),
    ))
}

/// The folder a download of `item` into `library` goes in, below the library's folder, to show
/// before it starts.
pub async fn planned_folder(state: &AppState, library: i64, item: i64) -> anyhow::Result<String> {
    let kind: LibraryKind = sqlx::query_scalar("SELECT kind FROM libraries WHERE id = ?")
        .bind(library)
        .fetch_one(&state.db)
        .await?;
    let first = first_folder(state, library)
        .await?
        .context("the library has no folder")?;
    let leaf = named(state, item).await?;
    let (stem, extension) = match kind {
        LibraryKind::Music => (leaf.title, "flac"),
        _ => (leaf.title, "mkv"),
    };
    let name = format!("{}.{extension}", naming::sanitize(&stem));
    let (folder, _) = match naming_of(state, library, item, kind).await? {
        Some((title, position, episode)) => {
            import::name_in_library(
                state,
                library,
                Path::new(&first),
                &title,
                Path::new(&name),
                position,
                episode,
            )
            .await?
        }
        None => video_place(state, library, item, &name).await?,
    };
    Ok(folder
        .strip_prefix(&first)
        .unwrap_or(&folder)
        .to_string_lossy()
        .into_owned())
}

/// Puts `path` on `item`: the next scan finds it known, and the title by the keys it gives. A title
/// shown in another library than the one it goes to is left to the scan.
async fn attach(
    state: &AppState,
    library: i64,
    item: i64,
    kind: LibraryKind,
    path: &Path,
) -> anyhow::Result<()> {
    let text = path.to_string_lossy().into_owned();
    let folders: Vec<(i64, String)> =
        sqlx::query_as("SELECT id, path FROM library_folders WHERE library_id = ? ORDER BY id")
            .bind(library)
            .fetch_all(&state.db)
            .await?;
    let (folder, root) = folders
        .into_iter()
        .find(|(_, root)| path.starts_with(root))
        .context("the library's folder changed")?;
    let meta = state.shares.stat(&text).await?;
    let keys = scan::keys(&state.shares, kind, folder, Path::new(&root), path, &meta).await?;
    let mut tx = crate::db::begin_write(&state.db).await?;
    // The item, its parent, its grandparent.
    let chain: Vec<(i64, i64)> = sqlx::query_as(
        "WITH RECURSIVE up(id, parent_id, library_id, depth) AS (
             SELECT id, parent_id, library_id, 0 FROM items WHERE id = ?
             UNION ALL SELECT i.id, i.parent_id, i.library_id, up.depth + 1 FROM items i JOIN up ON i.id = up.parent_id)
         SELECT id, library_id FROM up ORDER BY depth",
    )
    .bind(item)
    .fetch_all(&mut *tx)
    .await?;
    if chain.first().is_none_or(|(_, at)| *at != library) {
        return Ok(());
    }
    if let Some(keys) = keys.filter(|k| k.len() == chain.len()) {
        for ((id, _), key) in chain.iter().zip(keys.iter().rev()) {
            // Found by its own files already, or a name another title has: it keeps its key.
            sqlx::query(
                "UPDATE items SET match_key = ?1 WHERE id = ?2
                   AND NOT EXISTS (SELECT 1 FROM media_files f WHERE f.item_id = ?2
                        OR f.item_id IN (SELECT id FROM items WHERE parent_id = ?2)
                        OR f.item_id IN (SELECT g.id FROM items c JOIN items g ON g.parent_id = c.id WHERE c.parent_id = ?2))
                   AND NOT EXISTS (SELECT 1 FROM items o WHERE o.library_id = items.library_id AND o.id != ?2
                        AND coalesce(o.parent_id, 0) = coalesce(items.parent_id, 0) AND o.kind = items.kind AND o.match_key = ?1)",
            )
            .bind(key)
            .bind(id)
            .execute(&mut *tx)
            .await?;
        }
    }
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO media_files (item_id, library_id, folder_id, path, size, modified_at, added_at)
         VALUES (?, ?, ?, ?, ?, ?, {NOW}) ON CONFLICT (library_id, path) DO NOTHING"
    )))
    .bind(item)
    .bind(library)
    .bind(folder)
    .bind(&text)
    .bind(meta.size as i64)
    .bind(import::mtime(&meta))
    .execute(&mut *tx)
    .await?;
    // A song of this server's own from now on; its genre tag is read as any new one's.
    sqlx::query(
        "UPDATE items SET link_id = NULL, link_remote_id = NULL, genre_pending = 1 WHERE id = ? AND kind = 'track'",
    )
    .bind(item)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(())
}

/// Records the file as one Lithium put there, as an import does: an upgrade may replace it.
async fn record(state: &AppState, library: i64, item: i64, path: &Path) -> anyhow::Result<()> {
    let text = path.to_string_lossy().into_owned();
    let meta = state.shares.stat(&text).await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "INSERT INTO imported_files (path, library_id, title_key, season, episode, size, mtime, imported_at)
         SELECT ?1, ?2,
            CASE i.kind
                WHEN 'movie' THEN 'movie:tmdb:' || json_extract(i.external_ids, '$.tmdb')
                WHEN 'episode' THEN 'show:tvmaze:' || json_extract(g.external_ids, '$.tvmaze')
                WHEN 'track' THEN 'album:musicbrainz:' || json_extract(p.external_ids, '$.musicbrainz') END,
            CASE WHEN i.kind = 'episode' THEN p.index_number END,
            CASE WHEN i.kind = 'episode' THEN i.index_number END, ?3, ?4, {NOW}
         FROM items i LEFT JOIN items p ON p.id = i.parent_id LEFT JOIN items g ON g.id = p.parent_id WHERE i.id = ?5
         ON CONFLICT (path) DO NOTHING"
    )))
    .bind(&text)
    .bind(library)
    .bind(meta.size as i64)
    .bind(import::mtime(&meta))
    .bind(item)
    .execute(&state.db)
    .await?;
    Ok(())
}

/// After files are in: their folders are read (subtitles, covers), their titles matched here, and
/// what was wanted leaves the list.
async fn settle(state: &AppState, library: i64, added: Vec<Added>) -> anyhow::Result<()> {
    let dirs: HashSet<PathBuf> = added
        .iter()
        .filter_map(|a| a.path.parent().map(Path::to_path_buf))
        .collect();
    state
        .scanner
        .scan_dirs(library, dirs.into_iter().collect())
        .await?;
    let items = serde_json::to_string(&added.iter().map(|a| a.item).collect::<Vec<_>>())?;
    let kind: LibraryKind = sqlx::query_scalar("SELECT kind FROM libraries WHERE id = ?")
        .bind(library)
        .fetch_one(&state.db)
        .await?;
    if kind == LibraryKind::Music {
        super::music::settle(&state.db, library).await?;
    } else {
        // Matched here from now on. A movie needs a TMDB key for that: without one it keeps the
        // linked server's info (`super::needs_info`).
        sqlx::query(
            "UPDATE items SET metadata_status = 'pending', link_id = NULL, link_remote_id = NULL,
                link_updated = NULL, link_poster = 0, link_backdrop = 0
             WHERE metadata_status = 'linked' AND library_id = ?2
               AND (kind != 'movie' OR EXISTS (SELECT 1 FROM settings WHERE key = ?3 AND value != ''))
               AND EXISTS (SELECT 1 FROM media_files f WHERE f.library_id = ?2 AND f.item_id IN (SELECT value FROM json_each(?1))
                    AND (f.item_id = items.id OR f.item_id IN (SELECT id FROM items c WHERE c.parent_id = items.id)
                         OR f.item_id IN (SELECT g.id FROM items c JOIN items g ON g.parent_id = c.id WHERE c.parent_id = items.id)))",
        )
        .bind(&items)
        .bind(library)
        .bind(super::SETTING_TMDB_KEY)
        .execute(&state.db)
        .await?;
        sqlx::query("UPDATE links SET stamp = NULL WHERE id IN (SELECT link_id FROM link_libraries WHERE target_library_id = ?)")
            .bind(library)
            .execute(&state.db)
            .await?;
    }
    let wanted: Vec<i64> = sqlx::query_scalar(
        "SELECT DISTINCT w.id FROM json_each(?1) v JOIN items i ON i.id = v.value
         LEFT JOIN items p ON p.id = i.parent_id LEFT JOIN items g ON g.id = p.parent_id
         JOIN wanted w ON w.library_id = ?2 AND w.provider_id = json_extract(
            CASE w.kind WHEN 'movie' THEN i.external_ids WHEN 'album' THEN p.external_ids ELSE g.external_ids END,
            '$.' || w.provider)",
    )
    .bind(&items)
    .bind(library)
    .fetch_all(&state.db)
    .await?;
    for id in wanted {
        monitor::finish_if_done(state, id).await?;
    }
    state
        .events
        .publish("metadata.updated", json!({ "library_id": library }));
    state.metadata.request();
    state.analysis.request();
    crate::library::genres::request();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{beside_name, plain};

    #[test]
    fn names_from_another_server_stay_in_their_folder() {
        assert_eq!(plain("Heat (1995) 1080p.mkv"), "Heat (1995) 1080p.mkv");
        assert_eq!(plain("../../etc/Heat.mkv"), "Heat.mkv");
        assert_eq!(plain("..\\..\\Heat.mkv"), "Heat.mkv");
        assert!(!plain("a/..").contains(['/', '\\']));
    }

    #[test]
    fn what_goes_with_a_file_follows_its_name() {
        let here = |name| beside_name("Heat.1995.mkv", name, "Heat (1995)");
        assert_eq!(here("Heat.1995.en.srt").unwrap(), "Heat (1995).en.srt");
        assert_eq!(here("Cover.JPG").unwrap(), "cover.jpg");
        for not in [
            "Heat.1995.sh",
            "Other.srt",
            "Heat.1995/../../x.srt",
            "notes",
        ] {
            assert_eq!(here(not), None, "{not}");
        }
        assert_eq!(
            beside_name("01 - One.flac", "01 - One.lrc", "01 One").unwrap(),
            "01 One.lrc"
        );
    }
}
