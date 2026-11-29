mod common;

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
    let file = dir.join("Test.Movie.2024.1080p.WEB-DL.x264-LITH.mkv");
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
