use crate::common;

use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::http::{Method, StatusCode};
use common::{call, json, setup_owner};
use lithium_server::acquire::torrents::{Engine, EngineOptions};
use lithium_server::{AppState, build_router};
use serde_json::json;

fn free_port() -> u16 {
    std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port()
}

/// A local session seeding one 3 MB file; returns its address, the .torrent bytes and the data.
async fn seeder(dir: &std::path::Path) -> (Arc<librqbit::Session>, SocketAddr, Vec<u8>, Vec<u8>) {
    let content: Vec<u8> = (0..3 * 1024 * 1024u32)
        .map(|i| (i.wrapping_mul(2_654_435_761) >> 13) as u8)
        .collect();
    seed_file(dir, "Test.Movie.2024.1080p.WEB-DL.x264-LITH.mkv", content).await
}

/// A local session seeding `content` as `name`.
async fn seed_file(
    dir: &std::path::Path,
    name: &str,
    content: Vec<u8>,
) -> (Arc<librqbit::Session>, SocketAddr, Vec<u8>, Vec<u8>) {
    let file = dir.join(name);
    std::fs::write(&file, &content).unwrap();
    let spawner = librqbit::spawn_utils::BlockingSpawner::new(2);
    let torrent = librqbit::create_torrent(
        &file,
        librqbit::CreateTorrentOptions {
            name: None,
            trackers: vec![],
            piece_length: Some(262_144),
        },
        &spawner,
    )
    .await
    .unwrap()
    .as_bytes()
    .unwrap()
    .to_vec();
    let port = free_port();
    let session = librqbit::Session::new_with_opts(
        dir.to_path_buf(),
        librqbit::SessionOptions {
            dht: None,
            disable_trackers: true,
            disable_local_service_discovery: true,
            listen: Some(librqbit::ListenerOptions {
                listen_addr: SocketAddr::from(([127, 0, 0, 1], port)),
                enable_upnp_port_forwarding: false,
                ..Default::default()
            }),
            ..Default::default()
        },
    )
    .await
    .unwrap();
    session
        .add_torrent(
            librqbit::AddTorrent::from_bytes(torrent.clone()),
            Some(librqbit::AddTorrentOptions {
                overwrite: true,
                output_folder: Some(dir.to_string_lossy().into()),
                ..Default::default()
            }),
        )
        .await
        .unwrap();
    (
        session,
        SocketAddr::from(([127, 0, 0, 1], port)),
        torrent,
        content,
    )
}

/// Serves `bytes` as a .torrent at `/t.torrent`, and a redirect to a magnet at `/m`.
async fn torrent_server(bytes: Vec<u8>) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let app = Router::new().route(
        "/t.torrent",
        axum::routing::get(move || async move { bytes }),
    );
    tokio::spawn(axum::serve(listener, app).into_future());
    base
}

async fn app_with_engine(
    peer: SocketAddr,
) -> (Router, AppState, tempfile::TempDir, tempfile::TempDir) {
    let (mut state, data) = common::state().await;
    let downloads = tempfile::tempdir().unwrap();
    lithium_server::metadata::set_setting(
        &state.db,
        "downloads_dir",
        Some(&downloads.path().to_string_lossy()),
    )
    .await
    .unwrap();
    lithium_server::metadata::set_setting(
        &state.db,
        "torrent_port",
        Some(&free_port().to_string()),
    )
    .await
    .unwrap();
    state.torrents = Engine::new(
        state.db.clone(),
        state.events.clone(),
        data.path().to_path_buf(),
        EngineOptions {
            dht: false,
            trackers: false,
            upnp: false,
            initial_peers: vec![peer],
        },
    );
    (build_router(state.clone(), None), state, data, downloads)
}

async fn list(app: &Router, token: &str) -> serde_json::Value {
    json(call(app, Method::GET, "/api/v1/downloads", Some(token), None).await).await
}

#[tokio::test]
async fn downloads_a_torrent_from_a_peer_and_manages_it() {
    let seed_dir = tempfile::tempdir().unwrap();
    let (_seeder, peer, torrent, content) = seeder(seed_dir.path()).await;
    let base = torrent_server(torrent).await;
    let (app, state, _data, downloads) = app_with_engine(peer).await;
    let owner = setup_owner(&app).await;

    let body = json!({ "link": format!("{base}/t.torrent"), "release_title": "Test.Movie.2024.1080p.WEB-DL.x264-LITH", "indexer_id": null });
    let response = call(
        &app,
        Method::POST,
        "/api/v1/downloads",
        Some(&owner),
        Some(body.clone()),
    )
    .await;
    assert_eq!(response.status(), StatusCode::CREATED);
    let added = json(response).await;
    let id = added["id"].as_i64().unwrap();
    assert_eq!(added["name"], "Test.Movie.2024.1080p.WEB-DL.x264-LITH.mkv");
    assert_eq!(
        call(
            &app,
            Method::POST,
            "/api/v1/downloads",
            Some(&owner),
            Some(body)
        )
        .await
        .status(),
        StatusCode::CONFLICT
    );

    // It downloads from the local peer.
    let mut done = false;
    for _ in 0..300 {
        state.torrents.tick().await.unwrap();
        let view = list(&app, &owner).await;
        let d = &view["downloads"][0];
        if d["state"] == "seeding" {
            done = true;
            break;
        }
        assert_ne!(d["state"], "failed", "{d}");
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert!(
        done,
        "download did not finish: {}",
        list(&app, &owner).await
    );
    let file = downloads
        .path()
        .join("Test.Movie.2024.1080p.WEB-DL.x264-LITH.mkv");
    assert_eq!(std::fs::read(&file).unwrap(), content);
    let view = list(&app, &owner).await;
    assert_eq!(view["downloads"][0]["progress"], 1.0);
    assert!(view["downloads"][0]["completed_at"].is_string());

    // Pause and resume.
    let uri = format!("/api/v1/downloads/{id}");
    assert_eq!(
        call(
            &app,
            Method::POST,
            &format!("{uri}/pause"),
            Some(&owner),
            None
        )
        .await
        .status(),
        StatusCode::NO_CONTENT
    );
    assert_eq!(list(&app, &owner).await["downloads"][0]["state"], "paused");
    assert_eq!(
        call(
            &app,
            Method::POST,
            &format!("{uri}/resume"),
            Some(&owner),
            None
        )
        .await
        .status(),
        StatusCode::NO_CONTENT
    );
    assert_eq!(list(&app, &owner).await["downloads"][0]["state"], "seeding");

    // Removing keeps the files unless asked.
    assert_eq!(
        call(&app, Method::DELETE, &uri, Some(&owner), None)
            .await
            .status(),
        StatusCode::NO_CONTENT
    );
    assert!(
        list(&app, &owner).await["downloads"]
            .as_array()
            .unwrap()
            .is_empty()
    );
    assert!(file.exists(), "files kept");
    assert_eq!(
        call(&app, Method::DELETE, &uri, Some(&owner), None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn refuses_usenet_bad_links_and_missing_interfaces() {
    let (app, state, _data, _downloads) =
        app_with_engine(SocketAddr::from(([127, 0, 0, 1], 9))).await;
    let owner = setup_owner(&app).await;
    let add = |link: &str, protocol: Option<&str>| json!({ "link": link, "protocol": protocol });
    let status = |body| {
        let app = app.clone();
        let owner = owner.clone();
        async move {
            call(
                &app,
                Method::POST,
                "/api/v1/downloads",
                Some(&owner),
                Some(body),
            )
            .await
            .status()
        }
    };
    assert_eq!(
        status(add("http://x/a.nzb", Some("usenet"))).await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        status(add("not a link", None)).await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        status(add("magnet:?dn=no-hash", None)).await,
        StatusCode::BAD_REQUEST
    );

    lithium_server::metadata::set_setting(
        &state.db,
        "torrent_interface",
        Some("lithium-vpn-missing0"),
    )
    .await
    .unwrap();
    let magnet = "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=x";
    assert_eq!(
        status(add(magnet, None)).await,
        StatusCode::SERVICE_UNAVAILABLE
    );
    let view = list(&app, &owner).await;
    assert!(
        view["engine_error"]
            .as_str()
            .unwrap()
            .contains("lithium-vpn-missing0"),
        "{view}"
    );
    assert!(
        view["downloads"].as_array().unwrap().is_empty(),
        "nothing started"
    );
}

#[tokio::test]
async fn download_settings_are_validated() {
    let (app, _state, data, _downloads) =
        app_with_engine(SocketAddr::from(([127, 0, 0, 1], 9))).await;
    let owner = setup_owner(&app).await;
    let put = |body| {
        let app = app.clone();
        let owner = owner.clone();
        async move {
            call(
                &app,
                Method::PUT,
                "/api/v1/settings/downloads",
                Some(&owner),
                Some(body),
            )
            .await
        }
    };
    let folder = data.path().join("dl");
    let response =
        put(json!({ "folder": folder, "seed_ratio": 2.0, "seed_minutes": 60, "port": 51413 }))
            .await;
    assert_eq!(response.status(), StatusCode::OK);
    let settings = json(response).await;
    assert_eq!(
        (
            settings["seed_ratio"].as_f64(),
            settings["seed_minutes"].as_i64(),
            settings["port"].as_i64()
        ),
        (Some(2.0), Some(60), Some(51413))
    );
    assert!(folder.exists());
    for bad in [
        json!({ "folder": "relative/path" }),
        json!({ "port": 80 }),
        json!({ "seed_ratio": -1 }),
        json!({ "seed_minutes": -5 }),
    ] {
        assert_eq!(
            put(bad.clone()).await.status(),
            StatusCode::BAD_REQUEST,
            "{bad}"
        );
    }
}

/// Adds the seeded torrent and waits until the engine knows its files.
async fn add_and_wait_for_files(app: &Router, token: &str, base: &str) -> (i64, serde_json::Value) {
    let body = serde_json::json!({ "link": format!("{base}/t.torrent") });
    let added = json(
        call(
            app,
            Method::POST,
            "/api/v1/downloads",
            Some(token),
            Some(body),
        )
        .await,
    )
    .await;
    let id = added["id"].as_i64().unwrap();
    for _ in 0..100 {
        let response = call(
            app,
            Method::GET,
            &format!("/api/v1/downloads/{id}/files"),
            Some(token),
            None,
        )
        .await;
        if response.status() == StatusCode::OK {
            return (id, json(response).await);
        }
        assert_eq!(response.status(), StatusCode::CONFLICT);
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    panic!("the files never became known");
}

#[tokio::test]
async fn streams_serve_ranges_from_the_torrent_and_need_the_secret() {
    let seed_dir = tempfile::tempdir().unwrap();
    let (_seeder, peer, torrent, content) = seeder(seed_dir.path()).await;
    let base = torrent_server(torrent).await;
    let (app, state, _data, _downloads) = app_with_engine(peer).await;
    let owner = setup_owner(&app).await;
    let (id, files) = add_and_wait_for_files(&app, &owner, &base).await;
    assert_eq!(
        files[0]["name"],
        "Test.Movie.2024.1080p.WEB-DL.x264-LITH.mkv"
    );
    assert_eq!(files[0]["video"], true);
    assert_eq!(files[0]["size"], content.len());

    let (url, file) = state.torrents.prepare_stream(id, None).await.unwrap();
    assert_eq!(file.index, 0);
    let client = reqwest::Client::new();
    let part = client
        .get(&url)
        .header("range", "bytes=1000000-1000099")
        .send()
        .await
        .unwrap();
    assert_eq!(part.status(), reqwest::StatusCode::PARTIAL_CONTENT);
    assert_eq!(
        part.headers()["content-range"],
        format!("bytes 1000000-1000099/{}", content.len())
    );
    assert_eq!(
        part.bytes().await.unwrap().as_ref(),
        &content[1_000_000..1_000_100]
    );
    let tail = client
        .get(&url)
        .header("range", "bytes=-10")
        .send()
        .await
        .unwrap();
    assert_eq!(
        tail.bytes().await.unwrap().as_ref(),
        &content[content.len() - 10..]
    );
    let whole = client.get(&url).send().await.unwrap();
    assert_eq!(whole.status(), reqwest::StatusCode::OK);
    assert_eq!(whole.bytes().await.unwrap().len(), content.len());
    let beyond = client
        .get(&url)
        .header("range", format!("bytes={}-", content.len()))
        .send()
        .await
        .unwrap();
    assert_eq!(beyond.status(), reqwest::StatusCode::RANGE_NOT_SATISFIABLE);

    let mut parts: Vec<&str> = url.rsplitn(3, '/').collect();
    parts.reverse();
    let guessed = url.replace(&parts[0][parts[0].len() - 64..], &"0".repeat(64));
    assert_ne!(guessed, url);
    assert_eq!(
        client.get(&guessed).send().await.unwrap().status(),
        reqwest::StatusCode::NOT_FOUND
    );

    // Random bytes aren't media: probing fails as "not downloaded yet".
    let body = serde_json::json!({ "capabilities": {} });
    let response = call(
        &app,
        Method::POST,
        &format!("/api/v1/downloads/{id}/playback"),
        Some(&owner),
        Some(body),
    )
    .await;
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    let response = call(
        &app,
        Method::POST,
        &format!("/api/v1/downloads/{id}/playback"),
        Some(&owner),
        Some(serde_json::json!({ "capabilities": {}, "file": 7 })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn downloads_play_directly_or_converted_while_downloading() {
    let seed_dir = tempfile::tempdir().unwrap();
    let video = seed_dir.path().join("source.mkv");
    let made = std::process::Command::new("ffmpeg")
        .args([
            "-v",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "testsrc=duration=4:size=320x240:rate=24",
        ])
        .args(["-f", "lavfi", "-i", "sine=frequency=440:duration=4"])
        .args([
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-shortest",
        ])
        .arg(&video)
        .status();
    if !made.is_ok_and(|s| s.success()) {
        eprintln!("ffmpeg missing: skipped");
        return;
    }
    let content = std::fs::read(&video).unwrap();
    let (_seeder, peer, torrent, _) = seed_file(
        seed_dir.path(),
        "Clip.2024.1080p.WEB-DL.mkv",
        content.clone(),
    )
    .await;
    let base = torrent_server(torrent).await;
    let (app, _state, _data, _downloads) = app_with_engine(peer).await;
    let owner = setup_owner(&app).await;
    let (id, _) = add_and_wait_for_files(&app, &owner, &base).await;

    let direct = serde_json::json!({ "capabilities": { "containers": ["mkv", "matroska"], "video_codecs": ["h264"], "audio_codecs": ["aac"] } });
    let session = json(
        call(
            &app,
            Method::POST,
            &format!("/api/v1/downloads/{id}/playback"),
            Some(&owner),
            Some(direct),
        )
        .await,
    )
    .await;
    assert_eq!(session["method"], "direct", "{session}");
    let file = call(
        &app,
        Method::GET,
        session["url"].as_str().unwrap(),
        None,
        None,
    )
    .await;
    assert_eq!(file.status(), StatusCode::OK);
    assert_eq!(common::text_bytes(file).await, content);

    let converted = serde_json::json!({ "capabilities": { "hls": true, "video_codecs": ["h264"], "audio_codecs": ["aac"] } });
    let session = json(
        call(
            &app,
            Method::POST,
            &format!("/api/v1/downloads/{id}/playback"),
            Some(&owner),
            Some(converted),
        )
        .await,
    )
    .await;
    assert_ne!(session["method"], "direct", "{session}");
    let playlist = call(
        &app,
        Method::GET,
        session["url"].as_str().unwrap(),
        None,
        None,
    )
    .await;
    assert_eq!(
        playlist.status(),
        StatusCode::OK,
        "FFmpeg reads the torrent through the loopback stream"
    );
}
