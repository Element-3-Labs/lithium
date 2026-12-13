//! A movie's or show's trailer: a trailer file next to its media (found in the folder listings the
//! scanner keeps, `scan_dirs`), else the YouTube trailer TMDB lists (`items.trailer_key`).
//! For players that can't play YouTube (the Apple TV), the server prepares it as one MP4 in a
//! bounded cache: a local file remuxed (or converted) by FFmpeg, a YouTube one fetched by yt-dlp.

use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant, SystemTime};

use anyhow::{Context, Result, bail};
use sqlx::SqlitePool;
use tokio::process::Command;

use crate::AppState;
use crate::library::parse;

/// Prepared trailers take at most this much disk; the least recently prepared go first.
const CACHE_BYTES: u64 = 2 * 1024 * 1024 * 1024;
/// A trailer taking longer than this to fetch or convert is given up.
const PREPARE_TIMEOUT: Duration = Duration::from_secs(300);

/// One preparation at a time: two people asking for the same trailer get one file.
static PREPARING: LazyLock<tokio::sync::Mutex<()>> = LazyLock::new(|| tokio::sync::Mutex::new(()));
/// When yt-dlp last updated itself (once a day at most, after a failed fetch).
static UPDATED: Mutex<Option<Instant>> = Mutex::new(None);

/// The trailer file next to the media of `item` (a movie or show), if the scanner saw one.
pub async fn local(db: &SqlitePool, item: i64) -> Result<Option<PathBuf>> {
    // A movie's own file; a show's first episode file (its folder, or the season folder inside it).
    let media: Option<(String, String)> = sqlx::query_as(
        "SELECT i.kind, f.path FROM items i JOIN media_files f ON f.item_id = i.id
         WHERE i.id = ?1 AND i.kind = 'movie'
         UNION ALL
         SELECT 'show', f.path FROM items e JOIN media_files f ON f.item_id = e.id
         LEFT JOIN items s ON s.id = e.parent_id
         WHERE e.kind = 'episode' AND (e.parent_id = ?1 OR s.parent_id = ?1)
         LIMIT 1",
    )
    .bind(item)
    .fetch_optional(db)
    .await?;
    let Some((kind, path)) = media else {
        return Ok(None);
    };
    let file = Path::new(&path);
    let Some(dir) = file.parent() else {
        return Ok(None);
    };
    let dirs: Vec<&Path> = if kind == "show" {
        [Some(dir), dir.parent()].into_iter().flatten().collect()
    } else {
        vec![dir]
    };
    let stem = parse::stem(file).to_lowercase();
    for dir in dirs {
        // Named for it in its folder, then anything in its `trailers` folder.
        let own = sidecars(db, dir).await?.into_iter().find(|p| {
            let name = parse::stem(p).to_lowercase();
            parse::is_trailer(p)
                && (name == "trailer"
                    || kind == "show"
                    || name
                        .strip_prefix(&stem)
                        .is_some_and(|rest| rest.len() == "-trailer".len()))
        });
        if own.is_some() {
            return Ok(own);
        }
        let mut folder = Vec::new();
        for name in ["trailers", "Trailers"] {
            folder.extend(sidecars(db, &dir.join(name)).await?);
        }
        if let Some(first) = folder.into_iter().filter(|p| parse::is_trailer(p)).min() {
            return Ok(Some(first));
        }
    }
    Ok(None)
}

/// The files the scanner noted in `dir` besides its media.
async fn sidecars(db: &SqlitePool, dir: &Path) -> Result<Vec<PathBuf>> {
    let lists: Vec<String> = sqlx::query_scalar("SELECT sidecars FROM scan_dirs WHERE path = ?")
        .bind(dir.to_string_lossy())
        .fetch_all(db)
        .await?;
    Ok(lists
        .iter()
        .flat_map(|list| serde_json::from_str::<Vec<(PathBuf, i64)>>(list).unwrap_or_default())
        .map(|(path, _)| path)
        .collect())
}

/// Where `item`'s prepared trailer goes.
pub fn prepared(data_dir: &Path, item: i64) -> PathBuf {
    data_dir.join("trailers").join(format!("{item}.mp4"))
}

/// Prepares `item`'s trailer as an MP4 (kept from before when there), and gives its path.
pub async fn prepare(state: &AppState, item: i64) -> Result<PathBuf> {
    let out = prepared(&state.data_dir, item);
    let _one = PREPARING.lock().await;
    if out.is_file() {
        touch(&out);
        return Ok(out);
    }
    tokio::fs::create_dir_all(out.parent().expect("trailers folder")).await?;
    let part = out.with_extension("part.mp4");
    let _ = tokio::fs::remove_file(&part).await;
    let ffmpeg = state.transcoder.ffmpeg.clone();
    let made = if let Some(file) = local(&state.db, item).await? {
        let input = state.shares.input(&file.to_string_lossy());
        tokio::time::timeout(PREPARE_TIMEOUT, convert(&ffmpeg, &input, &part))
            .await
            .context("converting the trailer took too long")?
    } else {
        let key: Option<String> = sqlx::query_scalar("SELECT trailer_key FROM items WHERE id = ?")
            .bind(item)
            .fetch_one(&state.db)
            .await?;
        let Some(key) = key else { bail!("no trailer") };
        let ytdlp = ytdlp(&state.data_dir).await?;
        tokio::time::timeout(PREPARE_TIMEOUT, fetch(&ytdlp, &ffmpeg, &key, &part))
            .await
            .context("fetching the trailer took too long")?
    };
    if let Err(e) = made {
        let _ = tokio::fs::remove_file(&part).await;
        return Err(e);
    }
    tokio::fs::rename(&part, &out).await?;
    prune(out.parent().expect("trailers folder"), CACHE_BYTES);
    Ok(out)
}

/// A local trailer as an MP4 that starts at once: its video copied (H.264 and HEVC are what
/// trailers come in), its sound as AAC; converted whole when its video can't go in an MP4.
async fn convert(ffmpeg: &Path, input: &str, out: &Path) -> Result<()> {
    let run = |video: &[&str]| {
        let mut command = Command::new(ffmpeg);
        command
            .args([
                "-nostdin",
                "-loglevel",
                "error",
                "-y",
                "-i",
                input,
                "-map",
                "0:v:0",
                "-map",
                "0:a:0?",
            ])
            .args(video)
            .args([
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-movflags",
                "+faststart",
                "-f",
                "mp4",
            ])
            .arg(out)
            .kill_on_drop(true);
        command
    };
    if run(&["-c:v", "copy"]).status().await?.success() {
        return Ok(());
    }
    let output = run(&[
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p",
    ])
    .output()
    .await?;
    if !output.status.success() {
        bail!(
            "FFmpeg couldn't convert the trailer: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        );
    }
    Ok(())
}

/// TMDB's YouTube trailer `key`, fetched as H.264 up to 1080p with AAC (merged by our FFmpeg).
/// A failure updates yt-dlp (once a day at most: YouTube changes) and tries once more.
async fn fetch(ytdlp: &Path, ffmpeg: &Path, key: &str, out: &Path) -> Result<()> {
    let run = || async {
        Command::new(ytdlp)
            .args(["--no-playlist", "--no-progress", "--quiet", "--no-warnings", "--force-overwrites"])
            .args(["-f", "bv*[vcodec^=avc1][height<=1080]+ba[ext=m4a]/b[ext=mp4][vcodec^=avc1]/bv*[height<=1080]+ba/b"])
            .args(["--merge-output-format", "mp4", "--remux-video", "mp4", "--ffmpeg-location"])
            .arg(ffmpeg)
            .arg("-o")
            .arg(out)
            .arg(format!("https://www.youtube.com/watch?v={key}"))
            .kill_on_drop(true)
            .output()
            .await
    };
    let first = run().await?;
    if first.status.success() && out.is_file() {
        return Ok(());
    }
    let due = UPDATED
        .lock()
        .expect("update lock")
        .is_none_or(|at| at.elapsed() > Duration::from_secs(24 * 3600));
    if due {
        *UPDATED.lock().expect("update lock") = Some(Instant::now());
        let _ = Command::new(ytdlp)
            .arg("-U")
            .kill_on_drop(true)
            .output()
            .await;
        let again = run().await?;
        if again.status.success() && out.is_file() {
            return Ok(());
        }
    }
    bail!(
        "yt-dlp couldn't fetch the trailer: {}",
        String::from_utf8_lossy(&first.stderr).trim()
    )
}

/// Marks a prepared trailer as just used (the cache keeps the most recent).
fn touch(path: &Path) {
    if let Ok(file) = std::fs::File::options().append(true).open(path) {
        let _ = file.set_modified(SystemTime::now());
    }
}

/// Deletes the least recently used prepared trailers past `limit` bytes.
fn prune(dir: &Path, limit: u64) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    let mut files: Vec<(SystemTime, u64, PathBuf)> = entries
        .flatten()
        .filter_map(|e| {
            let meta = e.metadata().ok()?;
            let path = e.path();
            (meta.is_file() && !path.to_string_lossy().ends_with(".part.mp4")).then(|| {
                (
                    meta.modified().unwrap_or(SystemTime::UNIX_EPOCH),
                    meta.len(),
                    path,
                )
            })
        })
        .collect();
    files.sort_by_key(|f| std::cmp::Reverse(f.0));
    let mut total = 0;
    for (_, size, path) in files {
        total += size;
        if total > limit {
            let _ = std::fs::remove_file(path);
        }
    }
}

/// The yt-dlp release file for the platform this server was built for.
fn ytdlp_asset() -> Option<&'static str> {
    let target = env!("LITHIUM_TARGET");
    let musl = target.contains("musl");
    Some(match () {
        _ if target.contains("apple-darwin") => "yt-dlp_macos",
        _ if target.starts_with("x86_64") && target.contains("linux") => {
            if musl {
                "yt-dlp_musllinux"
            } else {
                "yt-dlp_linux"
            }
        }
        _ if target.starts_with("aarch64") && target.contains("linux") => {
            if musl {
                "yt-dlp_musllinux_aarch64"
            } else {
                "yt-dlp_linux_aarch64"
            }
        }
        _ if target.starts_with("x86_64") && target.contains("windows") => "yt-dlp.exe",
        _ if target.starts_with("aarch64") && target.contains("windows") => "yt-dlp_arm64.exe",
        _ => return None,
    })
}

/// yt-dlp: `LITHIUM_YTDLP` when set, else the one downloaded into the data folder, else the
/// system's, else today's release for the platform, checked against the release's SHA-256 list.
pub async fn ytdlp(data_dir: &Path) -> Result<PathBuf> {
    if let Ok(path) = std::env::var("LITHIUM_YTDLP") {
        return Ok(PathBuf::from(path));
    }
    let dir = data_dir.join("tools").join("yt-dlp");
    let mine = dir.join(if cfg!(windows) {
        "yt-dlp.exe"
    } else {
        "yt-dlp"
    });
    if mine.is_file() {
        return Ok(mine);
    }
    let system = PathBuf::from("yt-dlp");
    if Command::new(&system)
        .arg("--version")
        .kill_on_drop(true)
        .output()
        .await
        .is_ok_and(|o| o.status.success())
    {
        return Ok(system);
    }
    let Some(asset) = ytdlp_asset() else {
        bail!("no yt-dlp for this platform: install it")
    };
    let base = std::env::var("LITHIUM_YTDLP_DOWNLOADS")
        .unwrap_or_else(|_| "https://github.com/yt-dlp/yt-dlp/releases/latest/download".into());
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(300))
        .build()?;
    let sums = client
        .get(format!("{base}/SHA2-256SUMS"))
        .send()
        .await?
        .error_for_status()?
        .text()
        .await?;
    let Some(expected) = sums.lines().find_map(|l| {
        l.split_once("  ")
            .filter(|(_, name)| *name == asset)
            .map(|(sum, _)| sum.to_owned())
    }) else {
        bail!("yt-dlp's release lists no {asset}");
    };
    let bytes = client
        .get(format!("{base}/{asset}"))
        .send()
        .await?
        .error_for_status()?
        .bytes()
        .await?;
    let got = sha256(&bytes);
    if !got.eq_ignore_ascii_case(&expected) {
        bail!("yt-dlp's {asset} doesn't match its SHA-256");
    }
    tokio::fs::create_dir_all(&dir).await?;
    let part = mine.with_extension("part");
    tokio::fs::write(&part, &bytes).await?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        tokio::fs::set_permissions(&part, std::fs::Permissions::from_mode(0o755)).await?;
    }
    tokio::fs::rename(&part, &mine).await?;
    tracing::info!(path = %mine.display(), "yt-dlp ready (for trailers)");
    Ok(mine)
}

fn sha256(bytes: &[u8]) -> String {
    use sha2::Digest;
    sha2::Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_cache_keeps_the_most_recent_within_its_limit() {
        let dir = tempfile::tempdir().unwrap();
        for (i, name) in ["1.mp4", "2.mp4", "3.mp4"].iter().enumerate() {
            let path = dir.path().join(name);
            std::fs::write(&path, vec![0u8; 10]).unwrap();
            let file = std::fs::File::options().append(true).open(&path).unwrap();
            file.set_modified(SystemTime::UNIX_EPOCH + Duration::from_secs(100 * (i as u64 + 1)))
                .unwrap();
        }
        prune(dir.path(), 25);
        let mut left: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .flatten()
            .map(|e| e.file_name().into_string().unwrap())
            .collect();
        left.sort();
        assert_eq!(left, ["2.mp4", "3.mp4"]);
    }
}
