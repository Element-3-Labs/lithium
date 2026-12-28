//! Network shares against a real Samba server in Docker (pinned image). Skipped, with a note,
//! unless `LITHIUM_SMB_TESTS` is set and Docker runs.

use crate::common;

use std::path::Path;
use std::process::Command;
use std::time::Duration;

use axum::Router;
use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use common::{call, setup_owner, text_bytes};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use tempfile::TempDir;
use tower::ServiceExt;

const IMAGE: &str = "servercontainers/samba:smbd-only-a3.24.1-s4.23.8-r0";
const USER: &str = "lith";
const PASSWORD: &str = "lith-pass-1";

/// A Samba container serving a temporary folder as the share `media` (user `lith`).
pub struct Samba {
    name: String,
    pub port: u16,
    pub dir: TempDir,
}

impl Samba {
    /// `None` (the test returns early) without `LITHIUM_SMB_TESTS` or Docker.
    pub fn start() -> Option<Samba> {
        if std::env::var_os("LITHIUM_SMB_TESTS").is_none() {
            eprintln!(
                "skipped: set LITHIUM_SMB_TESTS=1 to run the network share tests (needs Docker)"
            );
            return None;
        }
        let dir = tempfile::tempdir().unwrap();
        let name = format!("lithium-smb-test-{}", uuid::Uuid::new_v4().simple());
        let started = Command::new("docker")
            .args(["run", "-d", "--name", &name, "-p", "127.0.0.1::445"])
            // The share's user is this user, so it may write in the test's folders (Linux checks).
            .args(["-e", &format!("ACCOUNT_{USER}={PASSWORD}"), "-e", &format!("UID_{USER}={}", uid())])
            .args([
                "-e",
                &format!("SAMBA_VOLUME_CONFIG_media=[media]; path=/shares/media; valid users = {USER}; guest ok = no; read only = no; browseable = yes"),
            ])
            .args(["-v", &format!("{}:/shares/media", dir.path().display()), IMAGE])
            .output();
        match started {
            Ok(out) if out.status.success() => {}
            other => {
                eprintln!("skipped: Docker couldn't start Samba: {other:?}");
                return None;
            }
        }
        let port = Command::new("docker")
            .args(["port", &name, "445"])
            .output()
            .unwrap();
        let port: u16 = String::from_utf8_lossy(&port.stdout)
            .lines()
            .next()
            .and_then(|l| l.rsplit(':').next())
            .and_then(|p| p.trim().parse().ok())
            .expect("mapped port");
        let samba = Samba { name, port, dir };
        // smbd answers a few seconds after the container starts.
        for _ in 0..60 {
            let ready = Command::new("docker")
                .args(["logs", &samba.name])
                .output()
                .unwrap();
            if String::from_utf8_lossy(&ready.stdout).contains("started")
                || String::from_utf8_lossy(&ready.stderr).contains("started")
            {
                std::thread::sleep(Duration::from_millis(500));
                return Some(samba);
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        panic!("Samba didn't start");
    }

    pub fn url(&self, path: &str) -> String {
        format!(
            "smb://127.0.0.1:{}/media{}{}",
            self.port,
            if path.is_empty() { "" } else { "/" },
            path
        )
    }

    /// Writes a file in the share's folder, as a program on the NAS would.
    pub fn put(&self, rel: &str, bytes: &[u8]) {
        let path = self.dir.path().join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, bytes).unwrap();
    }

    pub fn pause(&self) {
        Command::new("docker")
            .args(["pause", &self.name])
            .output()
            .unwrap();
    }

    pub fn unpause(&self) {
        Command::new("docker")
            .args(["unpause", &self.name])
            .output()
            .unwrap();
    }
}

#[cfg(unix)]
fn uid() -> u32 {
    // SAFETY: getuid has no preconditions.
    unsafe { libc::getuid() }
}

#[cfg(not(unix))]
fn uid() -> u32 {
    1000
}

impl Drop for Samba {
    fn drop(&mut self) {
        let _ = Command::new("docker")
            .args(["rm", "-f", &self.name])
            .output();
    }
}

pub struct Fixture {
    pub state: AppState,
    pub app: Router,
    pub token: String,
    _data: TempDir,
}

pub async fn fixture() -> Fixture {
    let (state, data) = common::state().await;
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    Fixture {
        state,
        app,
        token,
        _data: data,
    }
}

impl Fixture {
    pub async fn send(
        &self,
        method: Method,
        uri: &str,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        let response = call(&self.app, method, uri, Some(&self.token), body).await;
        let status = response.status();
        let bytes = text_bytes(response).await;
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    }

    /// Adds the container's share; returns its id.
    pub async fn add_share(&self, samba: &Samba) -> i64 {
        let body = json!({ "url": samba.url(""), "username": USER, "password": PASSWORD });
        let (status, share) = self
            .send(Method::POST, "/api/v1/network-shares", Some(body))
            .await;
        assert_eq!(status, StatusCode::CREATED, "{share}");
        share["id"].as_i64().unwrap()
    }

    /// Creates a library over `folders` and waits for its first scan.
    pub async fn library(&self, kind: &str, folders: &[String]) -> i64 {
        let body = json!({ "name": kind, "kind": kind, "folders": folders });
        let (status, library) = self
            .send(Method::POST, "/api/v1/libraries", Some(body))
            .await;
        assert_eq!(status, StatusCode::CREATED, "{library}");
        let id = library["id"].as_i64().unwrap();
        self.state.scanner.wait_idle(id).await;
        id
    }

    pub async fn files(&self, library: i64) -> Vec<(i64, String)> {
        sqlx::query_as("SELECT id, path FROM media_files WHERE library_id = ? ORDER BY path")
            .bind(library)
            .fetch_all(&self.state.db)
            .await
            .unwrap()
    }
}

#[tokio::test]
async fn shares_are_added_tested_browsed_and_scanned() {
    let Some(samba) = Samba::start() else { return };
    samba.put(
        "Movies/Big Buck (2008)/Big Buck (2008).mkv",
        &vec![1u8; 300_000],
    );
    // A real picture: its colours are read through the share.
    let mut poster = Vec::new();
    image::RgbImage::from_pixel(30, 45, image::Rgb([200, 40, 60]))
        .write_to(
            &mut std::io::Cursor::new(&mut poster),
            image::ImageFormat::Png,
        )
        .unwrap();
    samba.put("Movies/Big Buck (2008)/poster.jpg", &poster);
    samba.put(
        "Movies/Le Dîner 100% (2010)/Le Dîner 100% (2010).mp4",
        &vec![2u8; 200_000],
    );
    samba.put("Movies/.hidden/Nope (2001).mkv", &vec![3u8; 1000]);
    let f = fixture().await;

    // A wrong password is refused, with the reason, and nothing is stored.
    let body = json!({ "url": samba.url(""), "username": USER, "password": "wrong" });
    let (status, problem) = f
        .send(Method::POST, "/api/v1/network-shares", Some(body))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(
        problem["detail"]
            .as_str()
            .unwrap()
            .contains("sign-in failed"),
        "{problem}"
    );
    let (_, list) = f.send(Method::GET, "/api/v1/network-shares", None).await;
    assert_eq!(list, json!([]));

    // Test connection: a share, a server's shares, a wrong one; nothing stored.
    let test =
        |url: String, password: &str| json!({ "url": url, "username": USER, "password": password });
    let (_, ok) = f
        .send(
            Method::POST,
            "/api/v1/network-shares/test",
            Some(test(samba.url(""), PASSWORD)),
        )
        .await;
    assert_eq!(
        (ok["ok"].as_bool(), ok["entries"].as_u64()),
        (Some(true), Some(1)),
        "{ok}"
    );
    let server = format!("smb://127.0.0.1:{}", samba.port);
    let (_, listed) = f
        .send(
            Method::POST,
            "/api/v1/network-shares/test",
            Some(test(server, PASSWORD)),
        )
        .await;
    assert!(
        listed["shares"]
            .as_array()
            .unwrap()
            .iter()
            .any(|s| s == "media"),
        "{listed}"
    );
    let (_, missing) = f
        .send(
            Method::POST,
            "/api/v1/network-shares/test",
            Some(test(samba.url("Nope"), PASSWORD)),
        )
        .await;
    assert!(
        missing["reason"]
            .as_str()
            .unwrap()
            .contains("doesn't exist"),
        "{missing}"
    );

    let share = f.add_share(&samba).await;
    let (_, list) = f.send(Method::GET, "/api/v1/network-shares", None).await;
    let text = list.to_string();
    assert!(
        !text.contains(PASSWORD) && text.contains("\"password_set\":true"),
        "{text}"
    );
    let stored: String = sqlx::query_scalar("SELECT secret FROM network_shares")
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    assert!(!stored.contains(PASSWORD));

    // Browsing: the share's folders, no parent above its root.
    let (_, root) = f
        .send(
            Method::GET,
            &format!("/api/v1/network-shares/{share}/folders"),
            None,
        )
        .await;
    assert_eq!(root["folders"][0]["path"], samba.url("Movies"), "{root}");
    assert!(root["parent"].is_null());
    let (status, _) = f
        .send(
            Method::GET,
            &format!("/api/v1/network-shares/{share}/folders?path=../etc"),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // A library on the share: scanned like a local folder (hidden folders skipped).
    let library = f
        .library("movies", &[format!("{}/", samba.url("Movies"))])
        .await;
    let files = f.files(library).await;
    assert_eq!(
        files.iter().map(|(_, p)| p.as_str()).collect::<Vec<_>>(),
        [
            samba.url("Movies/Big Buck (2008)/Big Buck (2008).mkv"),
            samba.url("Movies/Le Dîner 100% (2010)/Le Dîner 100% (2010).mp4"),
        ]
    );
    let colors: Option<String> =
        sqlx::query_scalar("SELECT colors FROM items WHERE title = 'Big Buck'")
            .fetch_one(&f.state.db)
            .await
            .unwrap();
    assert!(
        colors.is_some(),
        "the poster's colours, read from the share"
    );
    let poster: Option<String> =
        sqlx::query_scalar("SELECT local_poster FROM items WHERE title = 'Big Buck'")
            .fetch_one(&f.state.db)
            .await
            .unwrap();
    assert_eq!(
        poster.as_deref(),
        Some(samba.url("Movies/Big Buck (2008)/poster.jpg").as_str())
    );

    // Streaming ranges from the share, as from a local file.
    let file = files[0].0;
    let request = Request::builder()
        .uri(format!("/api/v1/files/{file}/stream"))
        .header(header::AUTHORIZATION, format!("Bearer {}", f.token))
        .header(header::RANGE, "bytes=1000-1999")
        .body(Body::empty())
        .unwrap();
    let response = f.app.clone().oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(
        response.headers()[header::CONTENT_RANGE],
        "bytes 1000-1999/300000"
    );
    assert_eq!(text_bytes(response).await, vec![1u8; 1000]);

    // A file added on the NAS appears after the next quick scan.
    samba.put("Movies/New (2020)/New (2020).mkv", &vec![4u8; 1000]);
    f.state.scanner.request(library);
    tokio::time::sleep(Duration::from_millis(100)).await;
    f.state.scanner.wait_idle(library).await;
    assert_eq!(f.files(library).await.len(), 3);

    // A share libraries use can't be removed.
    let (status, problem) = f
        .send(
            Method::DELETE,
            &format!("/api/v1/network-shares/{share}"),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::CONFLICT, "{problem}");
}

#[tokio::test]
async fn a_mounted_folder_moves_onto_the_share_keeping_its_items() {
    let Some(samba) = Samba::start() else { return };
    samba.put("Music/Artist/Album/01 Song.flac", &vec![1u8; 2000]);
    let f = fixture().await;
    // The same files, seen through a local path (as a mount would show them).
    let mounted = samba.dir.path().join("Music");
    let library = f
        .library("music", &[mounted.to_string_lossy().into_owned()])
        .await;
    let before: Vec<(i64, String)> =
        sqlx::query_as("SELECT id, title FROM items WHERE library_id = ? ORDER BY id")
            .bind(library)
            .fetch_all(&f.state.db)
            .await
            .unwrap();
    assert_eq!(before.len(), 3, "{before:?}");

    f.add_share(&samba).await;
    let body = json!({ "folders": [samba.url("Music")] });
    let (status, updated) = f
        .send(
            Method::PATCH,
            &format!("/api/v1/libraries/{library}"),
            Some(body),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{updated}");
    f.state.scanner.wait_idle(library).await;
    tokio::time::sleep(Duration::from_millis(200)).await;
    f.state.scanner.wait_idle(library).await;
    let after: Vec<(i64, String)> =
        sqlx::query_as("SELECT id, title FROM items WHERE library_id = ? ORDER BY id")
            .bind(library)
            .fetch_all(&f.state.db)
            .await
            .unwrap();
    assert_eq!(after, before);
    assert_eq!(
        f.files(library).await[0].1,
        samba.url("Music/Artist/Album/01 Song.flac")
    );
}

/// What's under the share's folder: relative paths, sorted.
fn listing(samba: &Samba) -> Vec<String> {
    let mut out: Vec<String> = walkdir::WalkDir::new(samba.dir.path())
        .into_iter()
        .flatten()
        .filter(|e| e.file_type().is_file())
        .map(|e| {
            e.path()
                .strip_prefix(samba.dir.path())
                .unwrap()
                .to_string_lossy()
                .into_owned()
        })
        .collect();
    out.sort();
    out
}

#[tokio::test]
async fn media_tools_read_share_files_through_the_loopback() {
    let Some(samba) = Samba::start() else { return };
    let local = tempfile::tempdir().unwrap();
    let sample = local.path().join("Pattern (2024).mp4");
    if !common::sample_video(&sample) {
        return;
    }
    samba.put(
        "Movies/Pattern (2024)/Pattern (2024).mp4",
        &std::fs::read(&sample).unwrap(),
    );
    let f = fixture().await;
    f.add_share(&samba).await;
    let library = f.library("movies", &[samba.url("Movies")]).await;
    let (file, path) = f.files(library).await.remove(0);

    // ffprobe reads it through the loopback address.
    let (status, info) = f
        .send(Method::GET, &format!("/api/v1/files/{file}/info"), None)
        .await;
    assert_eq!(status, StatusCode::OK, "{info}");
    assert!(
        (info["duration"].as_f64().unwrap() - 2.0).abs() < 0.3,
        "{info}"
    );

    // A browser without H.264 gets it converted by FFmpeg reading the share.
    let client = json!({ "containers": ["webm"], "video_codecs": ["vp9"], "audio_codecs": ["opus"],
        "hls": true, "hdr": false, "max_height": 1080, "max_audio_channels": 2 });
    let (status, session) = f
        .send(
            Method::POST,
            &format!("/api/v1/files/{file}/playback"),
            Some(json!({ "capabilities": client })),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{session}");
    assert_ne!(session["method"], "direct", "{session}");
    let base = format!(
        "/api/v1/playback/{}",
        session["session_id"].as_str().unwrap()
    );
    let master = call(
        &f.app,
        Method::GET,
        &format!("{base}/master.m3u8"),
        None,
        None,
    )
    .await;
    assert_eq!(master.status(), StatusCode::OK);
    let index = String::from_utf8(
        text_bytes(
            call(
                &f.app,
                Method::GET,
                &format!("{base}/index.m3u8"),
                None,
                None,
            )
            .await,
        )
        .await,
    )
    .unwrap();
    assert!(index.contains(".m4s"), "{index}");

    // The loopback address: ranges with a valid token only, and no credentials in it.
    let url = f.state.shares.input(&path);
    assert!(
        url.starts_with("http://127.0.0.1:") && !url.contains(PASSWORD) && !url.contains(USER),
        "{url}"
    );
    let http = reqwest::Client::new();
    let ranged = http
        .get(&url)
        .header("Range", "bytes=0-99")
        .send()
        .await
        .unwrap();
    assert_eq!(ranged.status().as_u16(), 206);
    assert_eq!(ranged.bytes().await.unwrap().len(), 100);
    let forged = url.replace("&t=", "&t=0");
    assert_eq!(
        http.get(&forged).send().await.unwrap().status().as_u16(),
        403
    );
    let other = url.replace("Pattern%20%282024%29.mp4", "other.mp4");
    assert_eq!(
        http.get(&other).send().await.unwrap().status().as_u16(),
        403
    );
}

#[tokio::test]
async fn writes_onto_a_share_are_safe() {
    let Some(samba) = Samba::start() else { return };
    samba.put(
        "Movies/Big Buck (2008)/Big Buck (2008).mkv",
        &vec![1u8; 2000],
    );
    let f = fixture().await;
    f.add_share(&samba).await;
    let library = f.library("movies", &[samba.url("Movies")]).await;
    let shares = &f.state.shares;

    // A download copied in: under a temporary name, checked, then renamed; the source stays.
    let local = tempfile::tempdir().unwrap();
    let source = local.path().join("download.mkv");
    std::fs::write(&source, vec![9u8; 3 << 20]).unwrap();
    let dest = samba.url("Movies/New (2021)/New (2021).mkv");
    assert_eq!(shares.copy_in(&source, &dest).await.unwrap(), 3 << 20);
    assert!(source.exists());
    assert_eq!(
        std::fs::read(samba.dir.path().join("Movies/New (2021)/New (2021).mkv")).unwrap(),
        vec![9u8; 3 << 20]
    );

    // Artwork Lithium writes next to the media: replaced safely, and only while unchanged.
    let item: i64 =
        sqlx::query_scalar("SELECT id FROM items WHERE library_id = ? AND kind = 'movie'")
            .bind(library)
            .fetch_one(&f.state.db)
            .await
            .unwrap();
    let poster = samba.url("Movies/Big Buck (2008)/poster.jpg");
    let poster_path = Path::new(&poster);
    let write = |bytes: &'static [u8]| {
        lithium_server::library::artwork::write_ours(
            &f.state.db,
            shares,
            poster_path,
            library,
            item,
            "poster",
            bytes,
        )
    };
    assert!(write(b"one").await.unwrap());
    assert!(write(b"two").await.unwrap());
    assert_eq!(
        std::fs::read(samba.dir.path().join("Movies/Big Buck (2008)/poster.jpg")).unwrap(),
        b"two"
    );
    // The owner replaced it: Lithium leaves it alone.
    samba.put("Movies/Big Buck (2008)/poster.jpg", b"mine");
    assert!(!write(b"three").await.unwrap());
    assert_eq!(
        std::fs::read(samba.dir.path().join("Movies/Big Buck (2008)/poster.jpg")).unwrap(),
        b"mine"
    );
    assert!(
        listing(&samba).iter().all(|p| !p.contains(".part")),
        "{:?}",
        listing(&samba)
    );

    // The share stops answering mid-copy: the copy fails, and nothing shows up under the final name.
    std::fs::write(&source, vec![7u8; 64 << 20]).unwrap();
    let dest = samba.url("Movies/Stalled (2022)/Stalled (2022).mkv");
    let copy = shares.copy_in(&source, &dest);
    let pause = async {
        tokio::time::sleep(Duration::from_millis(150)).await;
        samba.pause();
    };
    let (copied, ()) = tokio::time::timeout(Duration::from_secs(120), async {
        tokio::join!(copy, pause)
    })
    .await
    .expect("the copy gives up instead of hanging");
    samba.unpause();
    if copied.is_ok() {
        eprintln!("the copy finished before the pause; nothing to check");
        return;
    }
    assert!(
        !samba
            .dir
            .path()
            .join("Movies/Stalled (2022)/Stalled (2022).mkv")
            .exists()
    );
    assert!(source.exists());
}

#[tokio::test]
async fn organizing_moves_files_on_the_share_and_undoes_them() {
    let Some(samba) = Samba::start() else { return };
    samba.put("Movies/the.matrix.1999.1080p.mkv", b"matrix");
    samba.put("Movies/the.matrix.1999.1080p.en.srt", b"subs");
    let f = fixture().await;
    f.add_share(&samba).await;
    let library = f.library("movies", &[samba.url("Movies")]).await;
    f.state.metadata.wait_idle().await;
    sqlx::query(
        "UPDATE items SET metadata_status = 'matched' WHERE library_id = ? AND kind = 'movie'",
    )
    .bind(library)
    .execute(&f.state.db)
    .await
    .unwrap();
    let before = listing(&samba);
    let (status, run) = f
        .send(
            Method::POST,
            &format!("/api/v1/libraries/{library}/organize"),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{run}");
    assert_eq!(listing(&samba), before, "a preview changes nothing");

    let done = apply(&f, library, &run).await;
    assert_eq!(done["counts"]["failed"], 0, "{done}");
    let moved = listing(&samba);
    assert_ne!(moved, before);
    assert!(
        moved
            .iter()
            .all(|p| p.contains('/') && p.matches('/').count() == 2),
        "into the movie's own folder: {moved:?}"
    );
    let path: String = sqlx::query_scalar("SELECT path FROM media_files WHERE library_id = ?")
        .bind(library)
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    assert!(
        path.starts_with(&samba.url("Movies/")) && path.ends_with(".mkv"),
        "{path}"
    );
    assert!(
        samba
            .dir
            .path()
            .join(path.strip_prefix(&format!("{}/", samba.url(""))).unwrap())
            .exists()
    );

    let (status, undo) = f
        .send(
            Method::POST,
            &format!("/api/v1/organize/{}/undo", run["id"]),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{undo}");
    let undone = apply(&f, library, &undo).await;
    assert_eq!(undone["counts"]["failed"], 0, "{undone}");
    assert_eq!(listing(&samba), before);
}

/// Applies an organize run and waits for it to finish.
async fn apply(f: &Fixture, library: i64, run: &Value) -> Value {
    let (status, applied) = f
        .send(
            Method::POST,
            &format!("/api/v1/organize/{}/apply", run["id"]),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::ACCEPTED, "{applied}");
    for _ in 0..400 {
        let (_, now) = f
            .send(
                Method::GET,
                &format!("/api/v1/organize/{}", run["id"]),
                None,
            )
            .await;
        if now["state"] != "applying" {
            f.state.scanner.wait_idle(library).await;
            return now;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!("the run didn't finish");
}

#[tokio::test]
async fn an_unanswering_share_goes_offline_without_hanging() {
    let Some(samba) = Samba::start() else { return };
    samba.put(
        "Movies/Big Buck (2008)/Big Buck (2008).mkv",
        &vec![1u8; 2000],
    );
    let f = fixture().await;
    f.add_share(&samba).await;
    let library = f.library("movies", &[samba.url("Movies")]).await;
    assert_eq!(f.files(library).await.len(), 1);

    samba.pause();
    let report = tokio::time::timeout(Duration::from_secs(90), f.state.scanner.scan(library))
        .await
        .expect("the scan gives up instead of hanging")
        .unwrap();
    assert!(
        report
            .error
            .as_deref()
            .unwrap_or_default()
            .starts_with("Offline"),
        "{report:?}"
    );
    // Its items are kept, and the rest of the server answers.
    assert_eq!(f.files(library).await.len(), 1);
    let (status, _) = f.send(Method::GET, "/api/v1/libraries", None).await;
    assert_eq!(status, StatusCode::OK);

    samba.unpause();
    f.state.scanner.retry_offline();
    let report = f.state.scanner.scan(library).await.unwrap();
    assert_eq!(report.error, None, "{report:?}");
}

#[tokio::test]
async fn changes_made_through_smb_arrive_by_notification() {
    let Some(samba) = Samba::start() else { return };
    samba.put("Music/Artist/Album/01 One.flac", &vec![1u8; 2000]);
    let f = fixture().await;
    f.state.scanner.start().await.unwrap();
    f.add_share(&samba).await;
    let library = f.library("music", &[samba.url("Music")]).await;
    assert_eq!(f.files(library).await.len(), 1);

    // Another computer copies a track onto the share.
    let addr = lithium_server::share::Addr::parse(&samba.url("")).unwrap();
    let credentials = lithium_server::share::Credentials {
        username: USER.into(),
        password: PASSWORD.into(),
        domain: String::new(),
    };
    let (mut client, tree) = lithium_server::share::Shares::connect(&addr, &credentials)
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_secs(1)).await;
    client
        .write_file(&tree, "Music/Artist/Album/02 Two.flac", &vec![2u8; 2000])
        .await
        .unwrap();
    for _ in 0..60 {
        if f.files(library).await.len() == 2 {
            return;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    panic!(
        "the new track didn't arrive within 15 s: {:?}",
        f.files(library).await
    );
}

#[tokio::test]
async fn an_unchanged_share_is_checked_in_a_few_round_trips() {
    let Some(samba) = Samba::start() else { return };
    for n in 0..1000 {
        samba.put(
            &format!("Movies/Movie {n} (2000)/Movie {n} (2000).mkv"),
            &vec![0u8; 4096],
        );
    }
    let f = fixture().await;
    f.add_share(&samba).await;
    let library = f.library("movies", &[samba.url("Movies")]).await;
    assert_eq!(f.files(library).await.len(), 1000);

    // The old way: a stat per folder.
    let started = std::time::Instant::now();
    for n in 0..1000 {
        f.state
            .shares
            .stat(&samba.url(&format!("Movies/Movie {n} (2000)")))
            .await
            .unwrap();
    }
    let stats = started.elapsed();

    // A quick check: the root's date, one listing for its folders' dates, nothing changed.
    let started = std::time::Instant::now();
    let report = f
        .state
        .scanner
        .scan_with(library, lithium_server::library::scan::Mode::Quick)
        .await
        .unwrap();
    let quick = started.elapsed();
    eprintln!("1,000 unchanged folders on a share: a stat each {stats:?}, quick check {quick:?}");
    assert_eq!(report, lithium_server::library::scan::ScanReport::default());
    assert!(
        quick * 5 < stats,
        "quick check {quick:?} should be far below a stat per folder ({stats:?})"
    );
}

#[tokio::test]
async fn a_shares_status_follows_checks() {
    let Some(samba) = Samba::start() else {
        return;
    };
    let f = fixture().await;
    let share = f.add_share(&samba).await;
    let status = |list: &Value| list[0]["status"].clone();
    let (_, list) = f.send(Method::GET, "/api/v1/network-shares", None).await;
    // Adding it signed in to it.
    assert_eq!(status(&list)["state"], "online", "{list}");

    let (code, checked) = f
        .send(
            Method::POST,
            &format!("/api/v1/network-shares/{share}/check"),
            None,
        )
        .await;
    assert_eq!(code, StatusCode::OK, "{checked}");
    assert_eq!(checked["status"]["state"], "online", "{checked}");
    assert!(checked["status"]["checked_at"].as_i64().unwrap() > 0);

    samba.pause();
    let (_, checked) = f
        .send(
            Method::POST,
            &format!("/api/v1/network-shares/{share}/check"),
            None,
        )
        .await;
    samba.unpause();
    assert_eq!(checked["status"]["state"], "offline", "{checked}");
    assert!(
        checked["status"]["error"]
            .as_str()
            .is_some_and(|e| !e.is_empty()),
        "{checked}"
    );
}

#[tokio::test]
async fn a_share_nobody_answers_for_is_offline_with_why() {
    let f = fixture().await;
    // A port nothing listens on.
    let port = std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port();
    let share: i64 = sqlx::query_scalar(
        "INSERT INTO network_shares (name, host, port, share, username, domain, secret, created_at)
         VALUES ('gone', '127.0.0.1', ?, 'media', '', '', NULL, '2026-01-01') RETURNING id",
    )
    .bind(port)
    .fetch_one(&f.state.db)
    .await
    .unwrap();
    let (code, checked) = f
        .send(
            Method::POST,
            &format!("/api/v1/network-shares/{share}/check"),
            None,
        )
        .await;
    assert_eq!(code, StatusCode::OK, "{checked}");
    assert_eq!(checked["status"]["state"], "offline", "{checked}");
    assert!(
        checked["status"]["error"]
            .as_str()
            .is_some_and(|e| e.contains("refused")
                || e.contains("reached")
                || e.contains("answer")),
        "{checked}"
    );
    // Not without signing in.
    let anonymous = common::call(
        &f.app,
        Method::POST,
        &format!("/api/v1/network-shares/{share}/check"),
        None,
        None,
    )
    .await;
    assert_eq!(anonymous.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn the_overview_measures_disks_behind_shares() {
    let Some(samba) = Samba::start() else { return };
    samba.put(
        "Movies/Big Buck (2008)/Big Buck (2008).mkv",
        &vec![1u8; 1000],
    );
    let f = fixture().await;
    f.add_share(&samba).await;
    f.library("movies", &[samba.url("Movies")]).await;
    let (status, stats) = f.send(Method::GET, "/api/v1/stats", None).await;
    assert_eq!(status, StatusCode::OK);
    let disks = stats["disks"].as_array().unwrap();
    assert_eq!(disks.len(), 1, "the share's disk: {stats}");
    assert_eq!(disks[0]["folders"], json!([samba.url("Movies")]));
    let (total, available) = (
        disks[0]["total"].as_u64().unwrap(),
        disks[0]["available"].as_u64().unwrap(),
    );
    assert!(total > 0 && available <= total, "{total} {available}");
}

#[tokio::test]
async fn the_start_of_a_coming_song_is_served_from_memory_byte_for_byte() {
    let Some(samba) = Samba::start() else { return };
    // 2.5 MB: past the kept megabyte.
    let bytes: Vec<u8> = (0..2_600_000u32).map(|i| (i % 253) as u8).collect();
    samba.put("Music/Song.flac", &bytes);
    let f = fixture().await;
    f.add_share(&samba).await;
    let path = samba.url("Music/Song.flac");
    let read = |range: Option<&'static str>| {
        let (shares, path) = (std::sync::Arc::clone(&f.state.shares), path.clone());
        async move {
            let mut headers = axum::http::HeaderMap::new();
            if let Some(range) = range {
                headers.insert(axum::http::header::RANGE, range.parse().unwrap());
            }
            let response = lithium_server::share::loopback::respond(&shares, &path, &headers).await;
            let status = response.status();
            (
                status,
                axum::body::to_bytes(response.into_body(), usize::MAX)
                    .await
                    .unwrap()
                    .to_vec(),
            )
        }
    };
    // Before and after warming: the same bytes, whole and across the kept megabyte's end.
    let (_, cold) = read(None).await;
    assert_eq!(cold, bytes);
    f.state.shares.warm(&path).await.unwrap();
    assert!(f.state.shares.heads.get(&path).is_some());
    let (status, whole) = read(None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(whole, bytes);
    let (status, across) = read(Some("bytes=1048000-1049999")).await;
    assert_eq!(status, StatusCode::PARTIAL_CONTENT);
    assert_eq!(across, bytes[1_048_000..1_050_000]);
    let (_, inside) = read(Some("bytes=10-19")).await;
    assert_eq!(inside, bytes[10..20]);
}

/// A cable to the NAS that can be pulled: connections on its port reach `to` until `cut`.
struct Cable {
    port: u16,
    up: tokio::sync::watch::Sender<bool>,
}

impl Cable {
    async fn plug(to: u16) -> Self {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let (up, state) = tokio::sync::watch::channel(true);
        tokio::spawn(async move {
            while let Ok((mut near, _)) = listener.accept().await {
                let mut state = state.clone();
                tokio::spawn(async move {
                    if !*state.borrow_and_update() {
                        return;
                    }
                    let mut far = tokio::net::TcpStream::connect(("127.0.0.1", to))
                        .await
                        .unwrap();
                    tokio::select! {
                        _ = tokio::io::copy_bidirectional(&mut near, &mut far) => {}
                        _ = state.changed() => {}
                    }
                });
            }
        });
        Self { port, up }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_file_being_read_survives_the_share_going_away() {
    let Some(mut samba) = Samba::start() else {
        return;
    };
    let cable = Cable::plug(samba.port).await;
    samba.port = cable.port;
    // Each 4 bytes their own position: a piece missed or read twice shows.
    let bytes: Vec<u8> = (0u32..24 << 18).flat_map(u32::to_le_bytes).collect();
    samba.put("Movies/Long (2024)/Long (2024).mp4", &bytes);
    let f = fixture().await;
    f.add_share(&samba).await;
    let path = samba.url("Movies/Long (2024)/Long (2024).mp4");

    let mut response = reqwest::get(f.state.shares.input(&path)).await.unwrap();
    assert_eq!(response.status().as_u16(), 200);
    let mut read = Vec::new();
    let mut cut = false;
    while let Some(chunk) = response.chunk().await.expect("the body never breaks") {
        read.extend_from_slice(&chunk);
        if !cut && read.len() > 4 << 20 {
            cut = true;
            cable.up.send(false).unwrap();
            let up = cable.up.clone();
            tokio::spawn(async move {
                tokio::time::sleep(Duration::from_secs(4)).await;
                up.send(true).unwrap();
            });
        }
    }
    assert!(cut);
    assert_eq!(read.len(), bytes.len());
    assert!(read == bytes, "the bytes differ");
}
