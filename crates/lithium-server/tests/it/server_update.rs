//! Updating the server from About: the check, a signed archive swapped in and the server starting
//! again, a wrongly signed one refused, and the Lithium Server app asked to update.

use std::io::Write;
use std::net::{IpAddr, Ipv4Addr};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use axum::Router;
use axum::extract::State;
use axum::routing::get;
use base64::Engine;
use ed25519_dalek::{Signer, SigningKey};
use lithium_server::api::server_update::TARGET;
use lithium_server::config::{Config, DataDirSource, LogFormat, Secret};
use reqwest::StatusCode;
use serde_json::{Value, json};

const SECRET: &str = "launch-secret";
const NEXT: &str = "99.0.0";
const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

/// A minisign key in Tauri's form (the public key's file, base64), and a signer of the same form.
struct Key(SigningKey);

impl Key {
    const ID: [u8; 8] = *b"lithium!";

    fn public(&self) -> String {
        let raw = [
            b"Ed".as_slice(),
            &Self::ID,
            self.0.verifying_key().as_bytes(),
        ]
        .concat();
        B64.encode(format!(
            "untrusted comment: test key\n{}\n",
            B64.encode(raw)
        ))
    }

    /// A legacy minisign signature (`Ed`: of the data itself), with its trusted comment's.
    fn sign(&self, data: &[u8]) -> String {
        let signature = self.0.sign(data).to_bytes();
        let comment = "timestamp:0\tfile:test";
        let global = self
            .0
            .sign(&[signature.as_slice(), comment.as_bytes()].concat())
            .to_bytes();
        let raw = [b"Ed".as_slice(), &Self::ID, &signature].concat();
        B64.encode(format!(
            "untrusted comment: test\n{}\ntrusted comment: {comment}\n{}\n",
            B64.encode(raw),
            B64.encode(global)
        ))
    }
}

/// The release archive: its one folder with the new program and web UI.
fn archive() -> Vec<u8> {
    let name = format!("lithium-server-{NEXT}-{TARGET}");
    let mut tar = tar::Builder::new(Vec::new());
    for (path, body) in [
        ("lithium-server", "new program"),
        ("web/index.html", "new page"),
    ] {
        let mut header = tar::Header::new_gnu();
        header.set_size(body.len() as u64);
        header.set_mode(0o755);
        header.set_cksum();
        tar.append_data(&mut header, format!("{name}/{path}"), body.as_bytes())
            .unwrap();
    }
    let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
    gz.write_all(&tar.into_inner().unwrap()).unwrap();
    gz.finish().unwrap()
}

/// Lithium's releases: the feed, this platform's archive and its signature (`tampered`: of other bytes).
async fn releases(key: &Key, tampered: Arc<AtomicBool>) -> String {
    let archive = archive();
    let good = key.sign(&archive);
    let bad = key.sign(b"something else");
    let file = format!("/download/v{NEXT}/lithium-server-{NEXT}-{TARGET}.tar.gz");
    let app = Router::new()
        .route(
            "/latest/download/latest.json",
            get(|| async { axum::Json(json!({ "version": NEXT })) }),
        )
        .route(&file, get(move || async move { archive }))
        .route(
            &format!("{file}.sig"),
            get(move |State(t): State<Arc<AtomicBool>>| async move {
                if t.load(Ordering::SeqCst) { bad } else { good }
            }),
        )
        .with_state(tampered);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(axum::serve(listener, app).into_future());
    base
}

fn config(data_dir: &Path, port: u16, source: DataDirSource) -> Config {
    Config {
        data_dir: data_dir.to_path_buf(),
        data_dir_source: source,
        config_file: None,
        host: IpAddr::V4(Ipv4Addr::LOCALHOST),
        port,
        ui_dir: None,
        log: "info".into(),
        log_format: LogFormat::Pretty,
        ffprobe: "ffprobe".into(),
        discovery: false,
        ffmpeg: "ffmpeg".into(),
        hardware_acceleration: lithium_server::config::HardwareAcceleration::None,
        max_transcodes: 1,
        manager_secret: Some(Secret(SECRET.into())),
    }
}

fn free_port() -> u16 {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    listener.local_addr().unwrap().port()
}

/// The server's API once it answers, and an owner's token.
async fn owner(base: &str) -> String {
    for _ in 0..200 {
        if reqwest::get(format!("{base}/health")).await.is_ok() {
            let setup = json!({ "username": "owner", "display_name": "Owner", "password": "correct horse battery" });
            let answer: Value = reqwest::Client::new()
                .post(format!("{base}/setup"))
                .json(&setup)
                .send()
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            return answer["token"].as_str().unwrap().to_owned();
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("the server didn't start");
}

/// The process's environment points the update at `releases`, `key` and `install` (each test is its own process).
fn point_at(releases: &str, key: &Key, install: &Path) {
    // SAFETY: set before the server starts, while no other thread reads the environment.
    unsafe {
        std::env::set_var("LITHIUM_RELEASES_URL", releases);
        std::env::set_var("LITHIUM_UPDATE_KEY", key.public());
        std::env::set_var("LITHIUM_INSTALL_DIR", install);
    }
}

#[tokio::test]
async fn a_signed_release_is_swapped_in_and_the_server_starts_again() {
    let key = Key(SigningKey::from_bytes(&[7; 32]));
    let tampered = Arc::new(AtomicBool::new(true));
    let releases = releases(&key, tampered.clone()).await;
    let install = tempfile::tempdir().unwrap();
    std::fs::write(install.path().join("lithium-server"), "old program").unwrap();
    std::fs::create_dir(install.path().join("web")).unwrap();
    std::fs::write(install.path().join("web/index.html"), "old page").unwrap();
    point_at(&releases, &key, install.path());

    let data = tempfile::tempdir().unwrap();
    let port = free_port();
    let base = format!("http://127.0.0.1:{port}/api/v1");
    let server = lithium_server::run_until(
        config(data.path(), port, DataDirSource::Flag),
        std::future::pending(),
    );
    let check = async {
        let token = owner(&base).await;
        let client = reqwest::Client::new();
        let url = format!("{base}/server/update");
        let found: Value = client
            .get(&url)
            .bearer_auth(&token)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(
            found,
            json!({ "version": env!("CARGO_PKG_VERSION"), "latest": NEXT, "how": "self", "waiting": false, "playing": [] })
        );

        // Signed with another key's signature: nothing changes.
        let refused = client.post(&url).bearer_auth(&token).send().await.unwrap();
        assert_eq!(refused.status(), StatusCode::BAD_GATEWAY);
        let why: Value = refused.json().await.unwrap();
        assert!(
            why["detail"]
                .as_str()
                .unwrap()
                .contains("isn't signed by Lithium"),
            "{why}"
        );
        assert_eq!(
            std::fs::read_to_string(install.path().join("lithium-server")).unwrap(),
            "old program"
        );

        tampered.store(false, Ordering::SeqCst);
        let started = client.post(&url).bearer_auth(&token).send().await.unwrap();
        assert_eq!(started.status(), StatusCode::ACCEPTED);
        let started: Value = started.json().await.unwrap();
        assert_eq!(
            started,
            json!({ "state": "restarting", "version": NEXT, "playing": [] })
        );
    };
    // The server stops by itself once the update is in place.
    let (result, ()) = tokio::time::timeout(Duration::from_secs(60), async {
        tokio::join!(server, check)
    })
    .await
    .expect("the server stops after the update");
    assert_eq!(result.unwrap(), lithium_server::Exit::Stopped);
    let read = |p: &str| std::fs::read_to_string(install.path().join(p)).unwrap();
    assert_eq!(
        (read("lithium-server"), read("web/index.html")),
        ("new program".into(), "new page".into())
    );
    assert_eq!(
        (
            read(".update-old/lithium-server"),
            read(".update-old/web/index.html")
        ),
        ("old program".into(), "old page".into())
    );
    assert!(!install.path().join(".update-new").exists());
    assert_eq!(
        lithium_server::api::server_update::installed_program(),
        Some(install.path().join("lithium-server"))
    );
}

#[tokio::test]
async fn the_server_app_is_asked_and_the_desktop_apps_server_refuses() {
    let key = Key(SigningKey::from_bytes(&[9; 32]));
    let releases = releases(&key, Arc::default()).await;
    let install = tempfile::tempdir().unwrap();
    point_at(&releases, &key, install.path());

    for (source, how) in [
        (DataDirSource::Desktop, "desktop"),
        (DataDirSource::ServerApp, "server-app"),
    ] {
        let data = tempfile::tempdir().unwrap();
        let port = free_port();
        let base = format!("http://127.0.0.1:{port}/api/v1");
        let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
        let server = lithium_server::run_until(config(data.path(), port, source), async {
            let _ = stopped.await;
        });
        let check = async {
            let token = owner(&base).await;
            let client = reqwest::Client::new();
            let url = format!("{base}/server/update");
            let found: Value = client
                .get(&url)
                .bearer_auth(&token)
                .send()
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            assert_eq!(found["how"], how);
            let started = client.post(&url).bearer_auth(&token).send().await.unwrap();
            let state = format!("{base}/manager/state");
            let busy: Value = client
                .get(&state)
                .bearer_auth(SECRET)
                .send()
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            if how == "desktop" {
                assert_eq!(started.status(), StatusCode::CONFLICT);
                assert_eq!(busy["update_requested"], false);
            } else {
                assert_eq!(started.status(), StatusCode::ACCEPTED);
                assert_eq!(
                    started.json::<Value>().await.unwrap(),
                    json!({ "state": "requested", "version": NEXT, "playing": [] })
                );
                assert_eq!(busy["update_requested"], true);
            }
            let _ = stop.send(());
        };
        let (result, ()) = tokio::time::timeout(Duration::from_secs(60), async {
            tokio::join!(server, check)
        })
        .await
        .expect("the server stops");
        result.unwrap();
    }
    // Nothing was installed by either.
    assert_eq!(
        lithium_server::api::server_update::installed_program(),
        None
    );
}

/// A film playing on the server at `base`: its session's address.
async fn film_playing(base: &str, token: &str, folder: &Path) -> String {
    let client = reqwest::Client::new();
    let library = json!({ "name": "Movies", "kind": "movies", "folders": [folder] });
    let made: Value = client
        .post(format!("{base}/libraries"))
        .bearer_auth(token)
        .json(&library)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let get = |path: String| {
        let request = client.get(format!("{base}{path}")).bearer_auth(token);
        async move { request.send().await.unwrap().json::<Value>().await.unwrap() }
    };
    for _ in 0..200 {
        let items = get(format!("/libraries/{}/items", made["id"])).await;
        if let Some(id) = items["items"][0]["id"].as_i64() {
            let item = get(format!("/items/{id}")).await;
            let playback = format!("{base}/files/{}/playback", item["files"][0]["id"]);
            let caps = json!({ "containers": ["mkv", "mp4"], "video_codecs": ["h264"], "audio_codecs": ["ac3"], "max_height": 2160, "max_audio_channels": 6 });
            let session: Value = client
                .post(playback)
                .bearer_auth(token)
                .json(&json!({ "capabilities": caps }))
                .send()
                .await
                .unwrap()
                .json()
                .await
                .unwrap();
            let id = session["session_id"].as_str();
            return format!(
                "{base}/playback/{}",
                id.unwrap_or_else(|| panic!("{session}"))
            );
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("the film wasn't found");
}

/// While someone watches, an update asked for waits until they're done, or until an admin says now.
#[tokio::test]
async fn an_update_never_cuts_someone_watching_unless_told_to() {
    let media = tempfile::tempdir().unwrap();
    if !crate::transcode::sample_mkv(&media.path().join("Heat (1995).mkv")) {
        return;
    }
    let key = Key(SigningKey::from_bytes(&[5; 32]));
    let releases = releases(&key, Arc::default()).await;
    let install = tempfile::tempdir().unwrap();
    std::fs::write(install.path().join("lithium-server"), "old program").unwrap();
    point_at(&releases, &key, install.path());
    let program = || std::fs::read_to_string(install.path().join("lithium-server")).unwrap();

    // The Lithium Server app is only told once nobody watches.
    let data = tempfile::tempdir().unwrap();
    let port = free_port();
    let base = format!("http://127.0.0.1:{port}/api/v1");
    let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
    let server =
        lithium_server::run_until(config(data.path(), port, DataDirSource::ServerApp), async {
            let _ = stopped.await;
        });
    let check = async {
        let token = owner(&base).await;
        let playing = film_playing(&base, &token, media.path()).await;
        let client = reqwest::Client::new();
        let post = |query: &str| {
            let url = format!("{base}/server/update{query}");
            let request = client.post(url).bearer_auth(&token);
            async move { request.send().await.unwrap().json::<Value>().await.unwrap() }
        };
        let told = || {
            let url = format!("{base}/manager/state");
            let request = client.get(url).bearer_auth(SECRET);
            async move {
                let state: Value = request.send().await.unwrap().json().await.unwrap();
                state["update_requested"].as_bool().unwrap()
            }
        };
        let answer = post("").await;
        assert_eq!(answer["state"], "waiting", "{answer}");
        assert_eq!(answer["playing"][0]["title"], "Heat");
        assert!(!told().await);
        client.delete(&playing).send().await.unwrap();
        assert!(told().await, "nobody watches any more");

        let _playing = film_playing(&base, &token, media.path()).await;
        assert!(!told().await);
        assert_eq!(post("?now=true").await["state"], "requested");
        assert!(told().await, "asked for now");
        let _ = stop.send(());
    };
    let (result, ()) = tokio::time::timeout(Duration::from_secs(60), async {
        tokio::join!(server, check)
    })
    .await
    .expect("the server stops");
    result.unwrap();
    assert_eq!(program(), "old program");
}

/// A server that installs the update itself: downloaded and checked at once, put in place when the
/// film ends.
#[tokio::test]
async fn a_server_updating_itself_waits_for_the_film_to_end() {
    let media = tempfile::tempdir().unwrap();
    if !crate::transcode::sample_mkv(&media.path().join("Heat (1995).mkv")) {
        return;
    }
    let key = Key(SigningKey::from_bytes(&[6; 32]));
    let releases = releases(&key, Arc::default()).await;
    let install = tempfile::tempdir().unwrap();
    std::fs::write(install.path().join("lithium-server"), "old program").unwrap();
    point_at(&releases, &key, install.path());
    let program = || std::fs::read_to_string(install.path().join("lithium-server")).unwrap();

    let data = tempfile::tempdir().unwrap();
    let port = free_port();
    let base = format!("http://127.0.0.1:{port}/api/v1");
    let server = lithium_server::run_until(
        config(data.path(), port, DataDirSource::Flag),
        std::future::pending(),
    );
    let check = async {
        let token = owner(&base).await;
        let playing = film_playing(&base, &token, media.path()).await;
        let client = reqwest::Client::new();
        let url = format!("{base}/server/update");
        for _ in 0..2 {
            // Asked twice: still one update, waiting.
            let request = client.post(&url).bearer_auth(&token);
            let answer: Value = request.send().await.unwrap().json().await.unwrap();
            assert_eq!(answer["state"], "waiting", "{answer}");
        }
        let request = client.get(&url).bearer_auth(&token);
        let found: Value = request.send().await.unwrap().json().await.unwrap();
        assert_eq!(found["waiting"], true, "{found}");
        tokio::time::sleep(Duration::from_secs(3)).await;
        assert_eq!(program(), "old program");
        client.delete(&playing).send().await.unwrap();
    };
    let (result, ()) = tokio::time::timeout(Duration::from_secs(60), async {
        tokio::join!(server, check)
    })
    .await
    .expect("the server stops once the film ended");
    assert_eq!(result.unwrap(), lithium_server::Exit::Stopped);
    assert_eq!(program(), "new program");
}
