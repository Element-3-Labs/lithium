//! Offline copies on this device: plain files in the app's data folder (as big as the disk
//! allows), downloaded here and served to the app's own player by a small HTTP server on
//! 127.0.0.1. Players read HTTP with byte ranges the way they read the Lithium server, which
//! they don't always do for the web view's own storage (`blob:` URLs).
//!
//! The page only keeps, measures and removes files in that folder, by plain names; the server
//! answers only requests carrying a secret chosen at each launch.

use std::collections::HashSet;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, State};
use tiny_http::{Header, Method, Request, Response, Server};
use tokio::io::AsyncWriteExt;

/// The offline folder, the launch's secret, the server's port (once started) and the downloads
/// asked to stop.
pub struct Offline {
    dir: PathBuf,
    secret: String,
    port: OnceLock<u16>,
    stopping: Mutex<HashSet<String>>,
}

impl Offline {
    pub fn new(dir: PathBuf) -> Self {
        let mut bytes = [0u8; 32];
        getrandom::fill(&mut bytes).expect("the system's random source");
        Self {
            dir,
            secret: bytes.iter().map(|b| format!("{b:02x}")).collect(),
            port: OnceLock::new(),
            stopping: Mutex::default(),
        }
    }

    /// The file for `name`, when it's a plain name (letters, digits, `_`, `-`, `.`; not hidden).
    fn path(&self, name: &str) -> Result<PathBuf, String> {
        if plain(name) {
            Ok(self.dir.join(name))
        } else {
            Err("not an offline file name".into())
        }
    }
}

fn plain(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 200
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
}

#[derive(Clone, serde::Serialize)]
struct Progress<'a> {
    name: &'a str,
    bytes: u64,
}

/// Downloads `url` (a link that authorizes itself) into `name`, resuming from the bytes held, and
/// reports the bytes held as `offline-progress` events, a few times a second.
#[tauri::command]
pub async fn offline_put(
    app: AppHandle,
    offline: State<'_, Offline>,
    name: String,
    url: String,
    size: u64,
) -> Result<(), String> {
    let path = offline.path(&name)?;
    offline.stopping.lock().expect("offline lock").remove(&name);
    fetch(
        &path,
        &url,
        size,
        |bytes| {
            let _ = app.emit("offline-progress", Progress { name: &name, bytes });
        },
        || offline.stopping.lock().expect("offline lock").remove(&name),
    )
    .await
}

/// Downloads `url` into `path`, resuming from its bytes; `tell` hears the bytes held, and `stop`
/// is asked between chunks (the bytes stay, to resume from).
async fn fetch(
    path: &Path,
    url: &str,
    size: u64,
    tell: impl Fn(u64),
    stop: impl Fn() -> bool,
) -> Result<(), String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("not a web address".into());
    }
    if let Some(dir) = path.parent() {
        tokio::fs::create_dir_all(dir)
            .await
            .map_err(|e| e.to_string())?;
    }
    let mut held = tokio::fs::metadata(path).await.map_or(0, |m| m.len());
    if held > size {
        held = 0;
    }
    if held == size {
        tell(held);
        return Ok(());
    }
    let mut request = reqwest::Client::new().get(url);
    if held > 0 {
        request = request.header(reqwest::header::RANGE, format!("bytes={held}-"));
    }
    let mut response = request.send().await.map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!(
            "the server answered {}",
            response.status().as_u16()
        ));
    }
    // A server that ignores the range sends everything again.
    if held > 0 && response.status() != reqwest::StatusCode::PARTIAL_CONTENT {
        held = 0;
    }
    let mut file = tokio::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(held == 0)
        .open(path)
        .await
        .map_err(|e| e.to_string())?;
    file.set_len(held).await.map_err(|e| e.to_string())?;
    tokio::io::AsyncSeekExt::seek(&mut file, SeekFrom::Start(held))
        .await
        .map_err(|e| e.to_string())?;
    let mut told = Instant::now();
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        if stop() {
            file.flush().await.map_err(|e| e.to_string())?;
            return Err("stopped".into());
        }
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        held += chunk.len() as u64;
        if told.elapsed() > Duration::from_millis(250) {
            told = Instant::now();
            tell(held);
        }
    }
    file.flush().await.map_err(|e| e.to_string())?;
    tell(held);
    if held == size {
        Ok(())
    } else {
        Err("the download stopped early".into())
    }
}

/// Stops the download of `name`, if one runs (its bytes stay, to resume from).
#[tauri::command]
pub fn offline_cancel(offline: State<'_, Offline>, name: String) {
    offline.stopping.lock().expect("offline lock").insert(name);
}

/// Bytes of `name` on the device (0 when it isn't there).
#[tauri::command]
pub fn offline_bytes(offline: State<'_, Offline>, name: String) -> Result<u64, String> {
    Ok(std::fs::metadata(offline.path(&name)?).map_or(0, |m| m.len()))
}

#[tauri::command]
pub fn offline_remove(offline: State<'_, Offline>, name: String) -> Result<(), String> {
    match std::fs::remove_file(offline.path(&name)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

#[derive(serde::Serialize)]
pub struct Usage {
    used: u64,
    free: Option<u64>,
}

/// Bytes the offline files use, and bytes free on their disk.
#[tauri::command]
pub fn offline_usage(offline: State<'_, Offline>) -> Usage {
    let used = std::fs::read_dir(&offline.dir)
        .map(|entries| {
            entries
                .flatten()
                .filter_map(|e| e.metadata().ok())
                .filter(|m| m.is_file())
                .map(|m| m.len())
                .sum()
        })
        .unwrap_or(0);
    let _ = std::fs::create_dir_all(&offline.dir);
    Usage {
        used,
        free: fs4::statvfs(&offline.dir).ok().map(|s| s.available_space()),
    }
}

/// Where the player reads offline files: `http://127.0.0.1:<port>/<secret>/`, the server
/// started on first use.
#[tauri::command]
pub fn offline_base(app: AppHandle) -> Result<String, String> {
    let offline = app.state::<Offline>();
    let port = match offline.port.get() {
        Some(port) => *port,
        None => {
            let server = Server::http("127.0.0.1:0").map_err(|e| e.to_string())?;
            let port = server
                .server_addr()
                .to_ip()
                .map(|a| a.port())
                .ok_or("no local port")?;
            let handle = app.clone();
            std::thread::spawn(move || {
                for request in server.incoming_requests() {
                    let handle = handle.clone();
                    std::thread::spawn(move || {
                        let offline = handle.state::<Offline>();
                        let _ = request_answer(request, &offline.dir, &offline.secret);
                    });
                }
            });
            *offline.port.get_or_init(|| port)
        }
    };
    Ok(format!("http://127.0.0.1:{port}/{}/", offline.secret))
}

fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name, value).expect("a valid header")
}

/// Answers one request to the local server.
fn request_answer(request: Request, dir: &Path, secret: &str) -> std::io::Result<()> {
    let cors = [
        header("Access-Control-Allow-Origin", "*"),
        header("Access-Control-Allow-Headers", "Range"),
        header(
            "Access-Control-Expose-Headers",
            "Content-Range, Accept-Ranges, Content-Length",
        ),
    ];
    if *request.method() == Method::Options {
        let mut response = Response::empty(204);
        for h in cors {
            response.add_header(h);
        }
        return request.respond(response);
    }
    let range = request
        .headers()
        .iter()
        .find(|h| h.field.equiv("Range"))
        .map(|h| h.value.as_str().to_owned());
    let answer = serve(request.url(), range.as_deref(), dir, secret);
    match answer {
        Ok(Served {
            status,
            file,
            start,
            length,
            total,
            kind,
        }) => {
            let mut response = Response::new(
                status.into(),
                cors.into(),
                file.take(length),
                Some(length as usize),
                None,
            );
            response.add_header(header("Accept-Ranges", "bytes"));
            response.add_header(header("Content-Type", &kind));
            if status == 206 {
                let end = start + length.saturating_sub(1);
                response.add_header(header(
                    "Content-Range",
                    &format!("bytes {start}-{end}/{total}"),
                ));
            }
            request.respond(response)
        }
        Err(status) => {
            let mut response = Response::empty(status);
            for h in cors {
                response.add_header(h);
            }
            if status == 416 {
                response.add_header(header("Content-Range", "bytes */0"));
            }
            request.respond(response)
        }
    }
}

struct Served {
    status: u16,
    file: File,
    start: u64,
    length: u64,
    total: u64,
    kind: String,
}

/// What `GET <url>` gets: the file, positioned at the range asked for, or an HTTP status.
fn serve(url: &str, range: Option<&str>, dir: &Path, secret: &str) -> Result<Served, u16> {
    let (path, query) = url.split_once('?').unwrap_or((url, ""));
    let mut parts = path.trim_start_matches('/').splitn(2, '/');
    if parts.next() != Some(secret) {
        return Err(403);
    }
    let name = parts.next().unwrap_or("");
    if !plain(name) {
        return Err(404);
    }
    let mut file = File::open(dir.join(name)).map_err(|_| 404u16)?;
    let total = file.metadata().map_err(|_| 500u16)?.len();
    let kind = query
        .split('&')
        .find_map(|p| p.strip_prefix("type="))
        .map(|t| t.replace("%2F", "/").replace("%2f", "/"))
        .filter(|t| {
            t.chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '-' | '+' | '.'))
        })
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| sniff(&mut file).into());
    let (status, start, end) = match range.map(|r| byte_range(r, total)) {
        None => (200, 0, total),
        Some(Some((start, end))) => (206, start, end),
        Some(None) => return Err(416),
    };
    file.seek(SeekFrom::Start(start)).map_err(|_| 500u16)?;
    Ok(Served {
        status,
        file,
        start,
        length: end - start,
        total,
        kind,
    })
}

/// A media type from the file's first bytes, for a file the page didn't name a type for: players
/// (WebKit's) won't play media of no type. Kept files are originals, in any format.
fn sniff(file: &mut File) -> &'static str {
    let mut head = [0u8; 12];
    let n = file.read(&mut head).unwrap_or(0);
    let _ = file.seek(SeekFrom::Start(0));
    match &head[..n] {
        [b'f', b'L', b'a', b'C', ..] => "audio/flac",
        [b'I', b'D', b'3', ..] => "audio/mpeg",
        // ADTS AAC (layer bits 00), else an MPEG audio frame.
        [0xFF, b, ..] if b & 0xF6 == 0xF0 => "audio/aac",
        [0xFF, b, ..] if b & 0xE0 == 0xE0 => "audio/mpeg",
        [b'O', b'g', b'g', b'S', ..] => "audio/ogg",
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'A', b'V', b'E'] => "audio/wav",
        [b'F', b'O', b'R', b'M', ..] => "audio/aiff",
        [_, _, _, _, b'f', b't', b'y', b'p', ..] => "video/mp4",
        [0x1A, 0x45, 0xDF, 0xA3, ..] => "video/webm",
        _ => "application/octet-stream",
    }
}

/// A `Range: bytes=…` header as `[start, end)` within `total` bytes; None when unsatisfiable.
fn byte_range(header: &str, total: u64) -> Option<(u64, u64)> {
    let spec = header.trim().strip_prefix("bytes=")?;
    // Players ask for one range; only the first of several is served.
    let spec = spec.split(',').next()?.trim();
    let (from, to) = spec.split_once('-')?;
    let (start, end) = match (from.trim(), to.trim()) {
        ("", suffix) => {
            let n: u64 = suffix.parse().ok()?;
            (total.saturating_sub(n), total)
        }
        (from, "") => (from.parse().ok()?, total),
        (from, to) => (
            from.parse().ok()?,
            to.parse::<u64>().ok()?.saturating_add(1).min(total),
        ),
    };
    (start < end && start < total).then_some((start, end))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_plain_names() {
        assert!(plain("srv-12-v3_a.flac"));
        for bad in ["", "../x", "a/b", ".hidden", "a\\b", "a b", ".."] {
            assert!(!plain(bad), "{bad}");
        }
    }

    #[test]
    fn ranges() {
        assert_eq!(byte_range("bytes=0-", 10), Some((0, 10)));
        assert_eq!(byte_range("bytes=2-4", 10), Some((2, 5)));
        assert_eq!(byte_range("bytes=5-100", 10), Some((5, 10)));
        assert_eq!(byte_range("bytes=-3", 10), Some((7, 10)));
        assert_eq!(byte_range("bytes=10-", 10), None);
        assert_eq!(byte_range("bytes=4-2", 10), None);
        assert_eq!(byte_range("items=0-1", 10), None);
    }

    fn folder() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lithium-offline-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("song.flac"), b"0123456789").unwrap();
        dir
    }

    #[test]
    fn a_file_with_no_type_is_known_by_its_first_bytes() {
        let dir =
            std::env::temp_dir().join(format!("lithium-offline-sniff-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for (bytes, kind) in [
            (&b"fLaC\0\0\0\x22"[..], "audio/flac"),
            (b"ID3\x04\0\0", "audio/mpeg"),
            (b"\xFF\xFB\x90\x00", "audio/mpeg"),
            (b"\xFF\xF1\x50\x80", "audio/aac"),
            (b"OggS\0\x02", "audio/ogg"),
            (b"RIFF\x24\0\0\0WAVEfmt ", "audio/wav"),
            (b"\0\0\0\x20ftypM4A ", "video/mp4"),
        ] {
            std::fs::write(dir.join("kept"), bytes).unwrap();
            let served = serve("/s/kept", None, &dir, "s").ok().unwrap();
            assert_eq!(served.kind, kind);
            // Read from the start all the same.
            assert_eq!(body(served), bytes);
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    fn body(served: Served) -> Vec<u8> {
        let mut out = Vec::new();
        served
            .file
            .take(served.length)
            .read_to_end(&mut out)
            .unwrap();
        out
    }

    #[test]
    fn serves_ranges_with_the_secret_only() {
        let dir = folder();
        let whole = serve("/s3cret/song.flac?type=audio%2Fflac", None, &dir, "s3cret")
            .ok()
            .unwrap();
        assert_eq!((whole.status, whole.kind.as_str()), (200, "audio/flac"));
        assert_eq!(body(whole), b"0123456789");

        let part = serve("/s3cret/song.flac", Some("bytes=4-"), &dir, "s3cret")
            .ok()
            .unwrap();
        assert_eq!((part.status, part.start, part.total), (206, 4, 10));
        assert_eq!(body(part), b"456789");

        assert_eq!(
            serve("/wrong/song.flac", None, &dir, "s3cret").err(),
            Some(403)
        );
        assert_eq!(serve("/song.flac", None, &dir, "s3cret").err(), Some(403));
        assert_eq!(
            serve("/s3cret/../song.flac", None, &dir, "s3cret").err(),
            Some(404)
        );
        assert_eq!(
            serve("/s3cret/missing", None, &dir, "s3cret").err(),
            Some(404)
        );
        assert_eq!(
            serve("/s3cret/song.flac", Some("bytes=20-"), &dir, "s3cret").err(),
            Some(416)
        );
        // A type that would inject a header is dropped.
        let odd = serve("/s3cret/song.flac?type=a%0D%0Ab", None, &dir, "s3cret")
            .ok()
            .unwrap();
        assert_eq!(odd.kind, "application/octet-stream");
    }

    /// A stub server for `body`, answering ranges like the Lithium server; its address.
    fn stub(body: &'static [u8]) -> String {
        let server = Server::http("127.0.0.1:0").unwrap();
        let port = server.server_addr().to_ip().unwrap().port();
        std::thread::spawn(move || {
            for request in server.incoming_requests() {
                let range = request
                    .headers()
                    .iter()
                    .find(|h| h.field.equiv("Range"))
                    .and_then(|h| byte_range(h.value.as_str(), body.len() as u64));
                let response = match range {
                    Some((start, end)) => Response::from_data(&body[start as usize..end as usize])
                        .with_status_code(206),
                    None => Response::from_data(body),
                };
                let _ = request.respond(response);
            }
        });
        format!("http://127.0.0.1:{port}/file")
    }

    #[tokio::test]
    async fn a_download_resumes_from_the_bytes_held() {
        let dir =
            std::env::temp_dir().join(format!("lithium-offline-fetch-{}", std::process::id()));
        let path = dir.join("movie.mp4");
        std::fs::create_dir_all(&dir).unwrap();
        // Half of it is already here.
        std::fs::write(&path, b"01234").unwrap();
        let url = stub(b"0123456789");
        let last = std::sync::atomic::AtomicU64::new(0);
        fetch(
            &path,
            &url,
            10,
            |b| last.store(b, std::sync::atomic::Ordering::Relaxed),
            || false,
        )
        .await
        .unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"0123456789");
        assert_eq!(last.into_inner(), 10);

        // Asked to stop: an error, and the bytes stay.
        std::fs::write(&path, b"012").unwrap();
        assert!(fetch(&path, &url, 10, |_| {}, || true).await.is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"012");

        // Not a web address: nothing is fetched.
        assert!(
            fetch(&path, "file:///etc/passwd", 10, |_| {}, || false)
                .await
                .is_err()
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
