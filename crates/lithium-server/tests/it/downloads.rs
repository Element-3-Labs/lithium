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
pub(crate) async fn seed_file(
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
pub(crate) async fn torrent_server(bytes: Vec<u8>) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let app = Router::new().route(
        "/t.torrent",
        axum::routing::get(move || async move { bytes }),
    );
    tokio::spawn(axum::serve(listener, app).into_future());
    base
}

pub(crate) async fn app_with_engine(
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

/// `POST /downloads/{id}/{action}`'s status.
async fn post_id(app: &Router, token: &str, action: &str, id: i64) -> StatusCode {
    call(
        app,
        Method::POST,
        &format!("/api/v1/downloads/{id}/{action}"),
        Some(token),
        None,
    )
    .await
    .status()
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

    // Added by hand: no indexer named. Grabbed from one: its name.
    assert!(list(&app, &owner).await["downloads"][0]["indexer_name"].is_null());
    sqlx::query(
        "INSERT INTO indexers (name, kind, url, created_at) VALUES ('Example Tracker', 'torznab', 'http://127.0.0.1:9', '2026-01-01T00:00:00Z')",
    )
    .execute(&state.db)
    .await
    .unwrap();
    sqlx::query("UPDATE downloads SET indexer_id = (SELECT id FROM indexers WHERE name = 'Example Tracker') WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await
        .unwrap();
    assert_eq!(
        list(&app, &owner).await["downloads"][0]["indexer_name"],
        "Example Tracker"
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
    // Asking for peers: it announces again and keeps seeding.
    let announce = format!("/api/v1/downloads/{id}/announce");
    assert_eq!(
        call(&app, Method::POST, &announce, Some(&owner), None)
            .await
            .status(),
        StatusCode::NO_CONTENT
    );
    state.torrents.tick().await.unwrap();
    assert_eq!(list(&app, &owner).await["downloads"][0]["state"], "seeding");
    // Its indexer caps uploads: the download is added again with the cap, and still seeds.
    sqlx::query("UPDATE indexers SET upload_limit = 100 WHERE name = 'Example Tracker'")
        .execute(&state.db)
        .await
        .unwrap();
    state.torrents.reapply_caps(None).await.unwrap();
    state.torrents.tick().await.unwrap();
    let view = list(&app, &owner).await;
    assert_eq!(view["downloads"][0]["progress"], 1.0);
    assert!(view["downloads"][0]["completed_at"].is_string());
    // With no library to go to, importing it records nothing: it isn't a failure.
    lithium_server::acquire::import::import(&state, id)
        .await
        .unwrap();
    assert!(list(&app, &owner).await["downloads"][0]["import_error"].is_null());

    // While it seeds, it says towards what.
    assert!(view["downloads"][0]["seed_goal"].is_object(), "{view}");
    // Its .mkv can be played.
    assert_eq!(view["downloads"][0]["playable"], true);

    // Its details: the file, done, and fetched.
    let uri = format!("/api/v1/downloads/{id}");
    let details = json(
        call(
            &app,
            Method::GET,
            &format!("{uri}/details"),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(details["files"].as_array().unwrap().len(), 1, "{details}");
    assert_eq!(details["files"][0]["wanted"], true);
    assert_eq!(details["files"][0]["done"], content.len());
    assert_eq!(details["info_hash"], added["info_hash"]);
    assert_eq!(
        call(
            &app,
            Method::GET,
            "/api/v1/downloads/999/details",
            Some(&owner),
            None
        )
        .await
        .status(),
        StatusCode::NOT_FOUND
    );

    // Choosing files: at least one, and only its own.
    let choose = |files: serde_json::Value| {
        let (app, owner, uri) = (app.clone(), owner.clone(), uri.clone());
        async move {
            call(
                &app,
                Method::PUT,
                &format!("{uri}/files"),
                Some(&owner),
                Some(json!({ "files": files })),
            )
            .await
            .status()
        }
    };
    assert_eq!(choose(json!([])).await, StatusCode::BAD_REQUEST);
    assert_eq!(choose(json!([5])).await, StatusCode::BAD_REQUEST);
    assert_eq!(choose(json!([0])).await, StatusCode::NO_CONTENT);

    // A finished download has no place in the queue.
    assert_eq!(
        call(
            &app,
            Method::PUT,
            &format!("{uri}/position"),
            Some(&owner),
            Some(json!({ "position": 0 }))
        )
        .await
        .status(),
        StatusCode::NOT_FOUND
    );

    // A recheck finds every piece on disk again.
    assert_eq!(
        call(
            &app,
            Method::POST,
            &format!("{uri}/recheck"),
            Some(&owner),
            None
        )
        .await
        .status(),
        StatusCode::NO_CONTENT
    );
    let mut rechecked = false;
    for _ in 0..100 {
        state.torrents.tick().await.unwrap();
        let details = json(
            call(
                &app,
                Method::GET,
                &format!("{uri}/details"),
                Some(&owner),
                None,
            )
            .await,
        )
        .await;
        if details["files"][0]["done"] == content.len()
            && list(&app, &owner).await["downloads"][0]["state"] == "seeding"
        {
            rechecked = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert!(rechecked, "{}", list(&app, &owner).await);

    // Pause and resume.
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
async fn removing_finished_downloads_deletes_their_files_but_never_a_librarys() {
    for library_in_downloads in [false, true] {
        let seed_dir = tempfile::tempdir().unwrap();
        let (_seeder, peer, torrent, content) = seeder(seed_dir.path()).await;
        let base = torrent_server(torrent).await;
        let (app, state, _data, downloads) = app_with_engine(peer).await;
        let owner = setup_owner(&app).await;
        let body = json!({ "link": format!("{base}/t.torrent"), "release_title": "Test.Movie.2024.1080p.WEB-DL.x264-LITH" });
        let added = call(
            &app,
            Method::POST,
            "/api/v1/downloads",
            Some(&owner),
            Some(body),
        )
        .await;
        assert_eq!(added.status(), StatusCode::CREATED);
        for _ in 0..300 {
            state.torrents.tick().await.unwrap();
            if list(&app, &owner).await["downloads"][0]["state"] == "seeding" {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        let file = downloads
            .path()
            .join("Test.Movie.2024.1080p.WEB-DL.x264-LITH.mkv");
        assert_eq!(std::fs::read(&file).unwrap(), content);
        if library_in_downloads {
            // A library reads its films right from the downloads folder: this file is its own.
            let library: i64 = sqlx::query_scalar(
                "INSERT INTO libraries (name, kind, created_at) VALUES ('Movies', 'movies', '2026-01-01T00:00:00Z') RETURNING id",
            )
            .fetch_one(&state.db)
            .await
            .unwrap();
            let folder: i64 = sqlx::query_scalar(
                "INSERT INTO library_folders (library_id, path) VALUES (?, ?) RETURNING id",
            )
            .bind(library)
            .bind(downloads.path().to_string_lossy())
            .fetch_one(&state.db)
            .await
            .unwrap();
            let item: i64 = sqlx::query_scalar(
                "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at)
                 VALUES (?, 'movie', 'Test Movie', 'test movie', 'test movie|2024', '2026-01-01T00:00:00Z') RETURNING id",
            )
            .bind(library)
            .fetch_one(&state.db)
            .await
            .unwrap();
            sqlx::query(
                "INSERT INTO media_files (item_id, library_id, folder_id, path, size, modified_at, added_at)
                 VALUES (?, ?, ?, ?, 1, 1, '2026-01-01T00:00:00Z')",
            )
            .bind(item)
            .bind(library)
            .bind(folder)
            .bind(file.to_string_lossy())
            .execute(&state.db)
            .await
            .unwrap();
        }

        let removed = json(
            call(
                &app,
                Method::POST,
                "/api/v1/downloads/remove-finished",
                Some(&owner),
                None,
            )
            .await,
        )
        .await;
        assert_eq!(removed["removed"], 1);
        assert!(
            list(&app, &owner).await["downloads"]
                .as_array()
                .unwrap()
                .is_empty(),
            "it leaves the list"
        );
        assert_eq!(
            file.exists(),
            library_in_downloads,
            "deleted from the downloads folder, unless a library holds it"
        );
    }
}

#[tokio::test]
async fn done_sharing_leaves_only_the_library_copy() {
    let seed_dir = tempfile::tempdir().unwrap();
    let (_seeder, peer, torrent, content) = seeder(seed_dir.path()).await;
    let base = torrent_server(torrent).await;
    let (app, state, _data, downloads) = app_with_engine(peer).await;
    let owner = setup_owner(&app).await;
    let body = json!({ "link": format!("{base}/t.torrent"), "release_title": "Test.Movie.2024.1080p.WEB-DL.x264-LITH" });
    let added = json(
        call(
            &app,
            Method::POST,
            "/api/v1/downloads",
            Some(&owner),
            Some(body),
        )
        .await,
    )
    .await;
    let id = added["id"].as_i64().unwrap();
    for _ in 0..300 {
        state.torrents.tick().await.unwrap();
        if list(&app, &owner).await["downloads"][0]["state"] == "seeding" {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let file = downloads
        .path()
        .join("Test.Movie.2024.1080p.WEB-DL.x264-LITH.mkv");
    assert_eq!(std::fs::read(&file).unwrap(), content);
    let remove_copy = || lithium_server::acquire::import::remove_download_copy(&state, id);

    // Still sharing: kept.
    let library = tempfile::tempdir().unwrap();
    let in_library = library.path().join("Test Movie (2024).mkv");
    let library_id: i64 = sqlx::query_scalar(
        "INSERT INTO libraries (name, kind, created_at) VALUES ('Movies', 'movies', '2026-01-01T00:00:00Z') RETURNING id",
    )
    .fetch_one(&state.db)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO imported_files (path, library_id, download_id, size, mtime, imported_at) VALUES (?, ?, ?, 1, 1, '2026-01-01T00:00:00Z')",
    )
    .bind(in_library.to_string_lossy())
    .bind(library_id)
    .bind(id)
    .execute(&state.db)
    .await
    .unwrap();
    sqlx::query("UPDATE downloads SET imported_at = '2026-01-01T00:00:00Z' WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await
        .unwrap();
    assert!(!remove_copy().await.unwrap(), "still sharing");

    // Done sharing, but its library file is gone: kept, it's the only copy.
    sqlx::query("UPDATE downloads SET state = 'completed' WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await
        .unwrap();
    assert!(!remove_copy().await.unwrap(), "the library lacks it");
    assert!(file.exists());

    // In the library: the downloads folder's copy goes, the library's stays, and it stays listed.
    std::fs::copy(&file, &in_library).unwrap();
    assert!(remove_copy().await.unwrap());
    assert!(!file.exists(), "its copy in the downloads folder is gone");
    assert_eq!(std::fs::read(&in_library).unwrap(), content);
    let listed = list(&app, &owner).await;
    assert_eq!(listed["downloads"][0]["files_removed"], true, "{listed}");
    assert_eq!(listed["downloads"][0]["state"], "completed");
    assert!(!remove_copy().await.unwrap(), "only once");
    // Nothing to resume: it isn't fetched again.
    call(
        &app,
        Method::POST,
        &format!("/api/v1/downloads/{id}/resume"),
        Some(&owner),
        None,
    )
    .await;
    state.torrents.tick().await.unwrap();
    assert!(!file.exists(), "not downloaded again");
}

#[tokio::test]
async fn leftovers_in_a_library_go_the_others_wait_for_a_person() {
    let seed_dir = tempfile::tempdir().unwrap();
    let (_seeder, peer, torrent, _content) = seeder(seed_dir.path()).await;
    let base = torrent_server(torrent).await;
    let (app, state, _data, downloads) = app_with_engine(peer).await;
    let owner = setup_owner(&app).await;
    let body = json!({ "link": format!("{base}/t.torrent") });
    call(
        &app,
        Method::POST,
        "/api/v1/downloads",
        Some(&owner),
        Some(body),
    )
    .await;
    for _ in 0..300 {
        state.torrents.tick().await.unwrap();
        if list(&app, &owner).await["downloads"][0]["state"] == "seeding" {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let root = downloads.path();
    let put = |rel: &str, text: &str| {
        let path = root.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, text).unwrap();
        path
    };
    // A download removed earlier, keeping its files, whose movie is in a library (a copy).
    let old = put("Old.Movie.2020/Old.Movie.2020.mkv", "the old movie");
    let library = tempfile::tempdir().unwrap();
    let in_library = library.path().join("Old Movie (2020).mkv");
    std::fs::write(&in_library, "the old movie").unwrap();
    let library_id: i64 = sqlx::query_scalar(
        "INSERT INTO libraries (name, kind, created_at) VALUES ('Movies', 'movies', '2026-01-01T00:00:00Z') RETURNING id",
    )
    .fetch_one(&state.db)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO imported_files (path, library_id, download_id, size, mtime, imported_at) VALUES (?, ?, 77, 13, 1, '2026-01-01T00:00:00Z')",
    )
    .bind(in_library.to_string_lossy())
    .bind(library_id)
    .execute(&state.db)
    .await
    .unwrap();
    // Something nobody knows; Lithium's own staging; a listed download not in the engine.
    let unknown = put("Unknown.bin", "who knows");
    let staging = put(".linked/5/Clip.mkv", "arriving");
    let failed = put("Failed.Thing/a.mkv", "partial");
    sqlx::query(
        "INSERT INTO downloads (info_hash, name, source, state, added_at) VALUES ('ffff', 'Failed.Thing', 'magnet:?x', 'failed', '2026-01-01T00:00:00Z')",
    )
    .execute(&state.db)
    .await
    .unwrap();
    let seeding = root.join("Test.Movie.2024.1080p.WEB-DL.x264-LITH.mkv");
    assert!(seeding.exists());

    // Listed for a person: only the unknown file (the library's copy goes on its own).
    let listed = json(
        call(
            &app,
            Method::GET,
            "/api/v1/downloads/leftovers",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(
        listed["files"],
        json!([{ "path": "Unknown.bin", "size": 9 }]),
        "{listed}"
    );

    // The periodic check deletes the one in a library, and its folder left empty.
    assert_eq!(
        lithium_server::acquire::import::clean_leftovers(&state)
            .await
            .unwrap(),
        1
    );
    assert!(!old.exists() && !root.join("Old.Movie.2020").exists());
    assert_eq!(
        std::fs::read_to_string(&in_library).unwrap(),
        "the old movie"
    );

    // Only leftovers are deleted: not a download's file, nor Lithium's, nor outside the folder.
    let delete = |paths: serde_json::Value| {
        let (app, owner) = (app.clone(), owner.clone());
        async move {
            json(
                call(
                    &app,
                    Method::DELETE,
                    "/api/v1/downloads/leftovers",
                    Some(&owner),
                    Some(json!({ "paths": paths })),
                )
                .await,
            )
            .await
        }
    };
    let outside = root.parent().unwrap().join("outside.txt");
    std::fs::write(&outside, "mine").unwrap();
    let none = delete(json!([
        "Test.Movie.2024.1080p.WEB-DL.x264-LITH.mkv",
        ".linked/5/Clip.mkv",
        "Failed.Thing/a.mkv",
        "../outside.txt"
    ]))
    .await;
    assert_eq!(none["deleted"], 0, "{none}");
    assert!(seeding.exists() && staging.exists() && failed.exists() && outside.exists());
    let done = delete(json!(["Unknown.bin"])).await;
    assert_eq!(done, json!({ "deleted": 1, "freed": 9 }));
    assert!(!unknown.exists());
    std::fs::remove_file(outside).unwrap();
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
/// A local session seeding a folder `Pack` of two 1 MB episodes; returns its address, the
/// .torrent bytes and the two contents.
async fn seed_pack(
    dir: &std::path::Path,
) -> (Arc<librqbit::Session>, SocketAddr, Vec<u8>, [Vec<u8>; 2]) {
    let pack = dir.join("Pack");
    std::fs::create_dir_all(&pack).unwrap();
    let contents = [7u32, 13].map(|seed| {
        (0..1024 * 1024u32)
            .map(|i| (i.wrapping_mul(2_654_435_761).wrapping_add(seed) >> 13) as u8)
            .collect::<Vec<u8>>()
    });
    std::fs::write(pack.join("Show.S01E01.1080p.mkv"), &contents[0]).unwrap();
    std::fs::write(pack.join("Show.S01E02.1080p.mkv"), &contents[1]).unwrap();
    let spawner = librqbit::spawn_utils::BlockingSpawner::new(2);
    let torrent = librqbit::create_torrent(
        &pack,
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
                output_folder: Some(pack.to_string_lossy().into()),
                ..Default::default()
            }),
        )
        .await
        .unwrap();
    (
        session,
        SocketAddr::from(([127, 0, 0, 1], port)),
        torrent,
        contents,
    )
}

#[tokio::test]
async fn a_stream_fetches_only_the_files_played() {
    let seed_dir = tempfile::tempdir().unwrap();
    let (_seeder, peer, torrent, contents) = seed_pack(seed_dir.path()).await;
    let (_app, state, _data, downloads) = app_with_engine(peer).await;
    // A streaming library's title for the download to stream.
    let library: i64 = sqlx::query_scalar(
        "INSERT INTO libraries (name, kind, source, created_at)
         VALUES ('Stream', 'shows', 'indexers', '2026-01-01T00:00:00Z') RETURNING id",
    )
    .fetch_one(&state.db)
    .await
    .unwrap();
    let show: i64 = sqlx::query_scalar(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at)
         VALUES (?, 'show', 'Show', 'show', 'tvmaze:1', '2026-01-01T00:00:00Z') RETURNING id",
    )
    .bind(library)
    .fetch_one(&state.db)
    .await
    .unwrap();

    let download = state
        .torrents
        .add(lithium_server::acquire::torrents::NewDownload {
            source: "Pack.torrent".into(),
            torrent: Some(torrent.into()),
            release_title: Some("Show.S01.1080p".into()),
            indexer_id: None,
            size: None,
            guid: None,
            target: None,
            stream_for: Some(show),
        })
        .await
        .unwrap();
    let id = download.id;
    // Added paused: known, but nothing fetched until a file is played.
    let mut files = Vec::new();
    for _ in 0..100 {
        if let Ok(found) = state.torrents.torrent_files(id).await {
            files = found;
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert_eq!(files.len(), 2);
    let on_disk = |name: &str| std::fs::read(downloads.path().join("Pack").join(name)).ok();
    let complete = |name: &'static str, content: &'static [u8]| {
        let path = downloads.path().join("Pack").join(name);
        async move {
            for _ in 0..200 {
                if std::fs::read(&path).ok().as_deref() == Some(content) {
                    return true;
                }
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            false
        }
    };
    let index = |name: &str| files.iter().find(|f| f.name.ends_with(name)).unwrap().index;
    let contents: &'static [Vec<u8>; 2] = Box::leak(Box::new(contents));

    // Playing episode 1 fetches episode 1 only.
    state
        .torrents
        .prepare_stream(id, Some(index("S01E01.1080p.mkv")))
        .await
        .unwrap();
    assert!(complete("Show.S01E01.1080p.mkv", &contents[0]).await);
    assert_ne!(
        on_disk("Show.S01E02.1080p.mkv").as_deref(),
        Some(&contents[1][..])
    );

    // Episode 2 is added to the same download.
    state
        .torrents
        .prepare_stream(id, Some(index("S01E02.1080p.mkv")))
        .await
        .unwrap();
    assert!(complete("Show.S01E02.1080p.mkv", &contents[1]).await);
    assert_eq!(
        state.torrents.id_of(&download.info_hash).await.unwrap(),
        Some(id)
    );
    let purpose: (String, Option<i64>) =
        sqlx::query_as("SELECT purpose, item_id FROM downloads WHERE id = ?")
            .bind(id)
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(purpose, ("stream".into(), Some(show)));
}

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

#[tokio::test]
async fn streams_are_neither_listed_nor_imported_as_downloads() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let insert = |hash: &'static str, purpose: &'static str| {
        let db = state.db.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO downloads (info_hash, name, source, state, added_at, completed_at, purpose)
                 VALUES (?, ?, 'magnet:?x', 'seeding', '2026-01-01T00:00:00Z', '2026-01-01T01:00:00Z', ?) RETURNING id",
            )
            .bind(hash)
            .bind(format!("Breeder.2026.1080p.WEB-DL-{purpose}"))
            .bind(purpose)
            .fetch_one(&db)
            .await
            .unwrap()
        }
    };
    let stream = insert("aaaa", "stream").await;
    let download = insert("bbbb", "download").await;

    // A finished stream isn't imported (it has no library to go to): no error either.
    lithium_server::acquire::import::import(&state, stream)
        .await
        .unwrap();
    lithium_server::acquire::import::import(&state, download)
        .await
        .unwrap();
    let error = |id: i64| {
        let db = state.db.clone();
        async move {
            sqlx::query_scalar::<_, Option<String>>(
                "SELECT import_error FROM downloads WHERE id = ?",
            )
            .bind(id)
            .fetch_one(&db)
            .await
            .unwrap()
        }
    };
    assert_eq!(error(stream).await, None);
    // Nor is a download without a library: it waits for one, which isn't a failure.
    assert_eq!(error(download).await, None);

    // Downloads lists the download, not the stream.
    let listed = list(&app, &owner).await;
    let ids: Vec<i64> = listed["downloads"]
        .as_array()
        .unwrap()
        .iter()
        .map(|d| d["id"].as_i64().unwrap())
        .collect();
    assert_eq!(ids, [download]);
}

#[tokio::test]
async fn adds_an_uploaded_torrent_file() {
    let seed_dir = tempfile::tempdir().unwrap();
    let (_seeder, peer, torrent, _content) = seeder(seed_dir.path()).await;
    let (app, state, _data, _downloads) = app_with_engine(peer).await;
    let owner = setup_owner(&app).await;
    let post = |uri: &'static str, bytes: Vec<u8>| {
        let request = axum::http::Request::builder()
            .method(Method::POST)
            .uri(uri)
            .header("authorization", format!("Bearer {owner}"))
            .header("content-type", "application/x-bittorrent")
            .body(axum::body::Body::from(bytes))
            .unwrap();
        tower::ServiceExt::oneshot(app.clone(), request)
    };

    let upload = |bytes: Vec<u8>| post("/api/v1/downloads/torrent", bytes);
    let inspect = |bytes: Vec<u8>| post("/api/v1/downloads/torrent/inspect", bytes);

    // Read first, so its library can be chosen before anything downloads.
    let response = inspect(torrent.clone()).await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(
        json(response).await["name"],
        "Test.Movie.2024.1080p.WEB-DL.x264-LITH.mkv"
    );
    assert_eq!(
        list(&app, &owner).await["downloads"]
            .as_array()
            .unwrap()
            .len(),
        0
    );
    assert_eq!(
        inspect(b"not a torrent".to_vec()).await.unwrap().status(),
        StatusCode::BAD_REQUEST
    );
    // Half a destination is refused, and adds nothing.
    assert_eq!(
        post("/api/v1/downloads/torrent?kind=movie", torrent.clone())
            .await
            .unwrap()
            .status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        list(&app, &owner).await["downloads"]
            .as_array()
            .unwrap()
            .len(),
        0
    );

    let response = upload(torrent.clone()).await.unwrap();
    assert_eq!(response.status(), StatusCode::CREATED);
    let added = json(response).await;
    assert_eq!(added["name"], "Test.Movie.2024.1080p.WEB-DL.x264-LITH.mkv");
    // The source a restart re-adds it from: a magnet of the file.
    let source: String = sqlx::query_scalar("SELECT source FROM downloads WHERE id = ?")
        .bind(added["id"].as_i64().unwrap())
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert!(source.starts_with("magnet:?xt=urn:btih:"), "{source}");
    assert_eq!(
        upload(torrent.clone()).await.unwrap().status(),
        StatusCode::CONFLICT
    );
    assert_eq!(
        inspect(torrent).await.unwrap().status(),
        StatusCode::CONFLICT
    );
    assert_eq!(
        upload(b"not a torrent".to_vec()).await.unwrap().status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        upload(vec![0; 11 * 1024 * 1024]).await.unwrap().status(),
        StatusCode::PAYLOAD_TOO_LARGE
    );
}

#[tokio::test]
async fn orders_the_queue_removes_finished_and_saves_limits() {
    let (app, state, _data, _downloads) =
        app_with_engine(SocketAddr::from(([127, 0, 0, 1], 9))).await;
    let owner = setup_owner(&app).await;
    let insert = |hash: &'static str, state_: &'static str, completed: Option<&'static str>| {
        let db = state.db.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO downloads (info_hash, name, source, state, added_at, completed_at)
                 VALUES (?, ?, 'magnet:?x', ?, '2026-01-01T00:00:00Z', ?) RETURNING id",
            )
            .bind(hash)
            .bind(format!("Download {hash}"))
            .bind(state_)
            .bind(completed)
            .fetch_one(&db)
            .await
            .unwrap()
        }
    };
    let a = insert("aaaa", "waiting", None).await;
    let b = insert("bbbb", "waiting", None).await;
    let c = insert("cccc", "waiting", None).await;
    let done = insert("dddd", "seeding", Some("2026-01-01T01:00:00Z")).await;
    let places = || async {
        let view = list(&app, &owner).await;
        let place = |id: i64| {
            view["downloads"]
                .as_array()
                .unwrap()
                .iter()
                .find(|d| d["id"] == id)
                .map(|d| d["queue_place"].clone())
        };
        [place(a), place(b), place(c), place(done)]
    };
    assert_eq!(
        places().await,
        [
            Some(json!(1)),
            Some(json!(2)),
            Some(json!(3)),
            Some(json!(null))
        ]
    );

    // The last one moves first; a finished one has no place.
    let position = |id: i64, at: usize| {
        let (app, owner) = (app.clone(), owner.clone());
        async move {
            call(
                &app,
                Method::PUT,
                &format!("/api/v1/downloads/{id}/position"),
                Some(&owner),
                Some(json!({ "position": at })),
            )
            .await
            .status()
        }
    };
    assert_eq!(position(c, 0).await, StatusCode::NO_CONTENT);
    assert_eq!(
        places().await,
        [
            Some(json!(2)),
            Some(json!(3)),
            Some(json!(1)),
            Some(json!(null))
        ]
    );
    assert_eq!(position(a, 99).await, StatusCode::NO_CONTENT);
    assert_eq!(
        places().await,
        [
            Some(json!(3)),
            Some(json!(2)),
            Some(json!(1)),
            Some(json!(null))
        ]
    );
    assert_eq!(position(done, 0).await, StatusCode::NOT_FOUND);

    // The seeding one says towards what: the global ratio by default.
    let view = list(&app, &owner).await;
    let seeding = view["downloads"]
        .as_array()
        .unwrap()
        .iter()
        .find(|d| d["id"] == done)
        .unwrap()
        .clone();
    assert_eq!(seeding["seed_goal"]["both"], false, "{seeding}");
    assert!(seeding["seed_goal"]["seeded_minutes"].as_i64().unwrap() > 0);
    assert!(view["port"]["port"].as_i64().unwrap() > 0, "{view}");
    assert_eq!(view["speed_limited"], false);
    // Files not known (no engine has them): nothing to play.
    assert_eq!(seeding["playable"], false);

    // Removing what finished keeps the rest.
    let removed = json(
        call(
            &app,
            Method::POST,
            "/api/v1/downloads/remove-finished",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(removed["removed"], 1);
    assert_eq!(
        list(&app, &owner).await["downloads"]
            .as_array()
            .unwrap()
            .len(),
        3
    );

    // Limits are saved and reported.
    let put = |body: serde_json::Value| {
        let (app, owner) = (app.clone(), owner.clone());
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
    let response = put(json!({ "speed_limited": true, "download_limit": 1000, "upload_limit": 100, "max_active": 2 })).await;
    assert_eq!(response.status(), StatusCode::OK);
    let settings = json(response).await;
    assert_eq!(
        (
            &settings["speed_limited"],
            &settings["download_limit"],
            &settings["upload_limit"],
            &settings["max_active"]
        ),
        (&json!(true), &json!(1000), &json!(100), &json!(2))
    );
    assert_eq!(list(&app, &owner).await["speed_limited"], true);
    assert_eq!(
        put(json!({ "max_active": 101 })).await.status(),
        StatusCode::BAD_REQUEST
    );
}

#[tokio::test]
async fn runs_only_so_many_downloads_at_once_in_queue_order() {
    // Two torrents nobody seeds (the peer is unreachable): both stay unfinished.
    let seed_dir = tempfile::tempdir().unwrap();
    let mut torrents = Vec::new();
    for name in ["One.mkv", "Two.mkv"] {
        let (_session, _, torrent, _) =
            seed_file(seed_dir.path(), name, name.repeat(40_000).into_bytes()).await;
        torrents.push(torrent);
    }
    let (app, state, _data, _downloads) =
        app_with_engine(SocketAddr::from(([127, 0, 0, 1], 9))).await;
    let owner = setup_owner(&app).await;
    let settings = |body: serde_json::Value| {
        let (app, owner) = (app.clone(), owner.clone());
        async move {
            let status = call(
                &app,
                Method::PUT,
                "/api/v1/settings/downloads",
                Some(&owner),
                Some(body),
            )
            .await
            .status();
            assert_eq!(status, StatusCode::OK);
        }
    };
    settings(json!({ "max_active": 1 })).await;
    let mut ids = Vec::new();
    for torrent in torrents {
        let request = axum::http::Request::builder()
            .method(Method::POST)
            .uri("/api/v1/downloads/torrent")
            .header("authorization", format!("Bearer {owner}"))
            .header("content-type", "application/x-bittorrent")
            .body(axum::body::Body::from(torrent))
            .unwrap();
        let response = tower::ServiceExt::oneshot(app.clone(), request)
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::CREATED);
        ids.push(json(response).await["id"].as_i64().unwrap());
    }
    // Ticks until the queue is as expected, and checks it stays so: a torrent being handed to the
    // engine or checking its files is only run or held once that's done, however long it takes.
    let settles_at = |expected: [(&'static str, Option<i64>); 2]| {
        let (app, owner, state, ids) = (&app, &owner, &state, &ids);
        async move {
            let states = || async {
                state.torrents.tick().await.unwrap();
                let view = list(app, owner).await;
                let downloads = view["downloads"].as_array().unwrap();
                ids.iter()
                    .map(|id| {
                        let d = downloads.iter().find(|d| d["id"] == *id).unwrap();
                        (
                            d["state"].as_str().unwrap().to_owned(),
                            d["queue_place"].as_i64(),
                        )
                    })
                    .collect::<Vec<_>>()
            };
            let expected = expected.map(|(state, place)| (state.to_owned(), place));
            let mut now = states().await;
            for _ in 0..600 {
                if now == expected {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
                now = states().await;
            }
            assert_eq!(now, expected);
            assert_eq!(states().await, expected, "it changed again");
        }
    };

    // The first added runs; the second waits, first in line.
    settles_at([("downloading", None), ("waiting", Some(1))]).await;

    // Moved ahead, the second runs and the first waits.
    let status = call(
        &app,
        Method::PUT,
        &format!("/api/v1/downloads/{}/position", ids[1]),
        Some(&owner),
        Some(json!({ "position": 0 })),
    )
    .await
    .status();
    assert_eq!(status, StatusCode::NO_CONTENT);
    settles_at([("waiting", Some(1)), ("downloading", None)]).await;

    // Pause all pauses both, the one waiting its turn too (already paused in the engine); Resume all
    // brings back the queue as it was.
    let post = |uri: &'static str| {
        let (app, owner) = (&app, &owner);
        async move {
            call(app, Method::POST, uri, Some(owner), None)
                .await
                .status()
        }
    };
    assert_eq!(
        post("/api/v1/downloads/pause-all").await,
        StatusCode::NO_CONTENT
    );
    let states = || async {
        let view = list(&app, &owner).await;
        ids.iter()
            .map(|id| {
                view["downloads"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|d| d["id"] == *id)
                    .unwrap()["state"]
                    .as_str()
                    .unwrap()
                    .to_owned()
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(states().await, ["paused", "paused"]);
    state.torrents.tick().await.unwrap();
    assert_eq!(states().await, ["paused", "paused"], "they stay paused");
    assert_eq!(
        post("/api/v1/downloads/pause-all").await,
        StatusCode::NO_CONTENT,
        "again: nothing to do"
    );
    assert_eq!(
        post("/api/v1/downloads/resume-all").await,
        StatusCode::NO_CONTENT
    );
    settles_at([("waiting", Some(1)), ("downloading", None)]).await;

    // Started now: the one waiting runs too, past the limit, and says so; paused, it's back in line.
    let start_now = format!("/api/v1/downloads/{}/start-now", ids[0]);
    assert_eq!(
        call(&app, Method::POST, &start_now, Some(&owner), None)
            .await
            .status(),
        StatusCode::NO_CONTENT
    );
    settles_at([("downloading", None), ("downloading", None)]).await;
    let first = |view: serde_json::Value| {
        view["downloads"]
            .as_array()
            .unwrap()
            .iter()
            .find(|d| d["id"] == ids[0])
            .unwrap()
            .clone()
    };
    assert_eq!(first(list(&app, &owner).await)["start_now"], true);
    assert_eq!(
        post_id(&app, &owner, "pause", ids[0]).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(first(list(&app, &owner).await)["start_now"], false);
    assert_eq!(
        post_id(&app, &owner, "resume", ids[0]).await,
        StatusCode::NO_CONTENT
    );
    settles_at([("waiting", Some(1)), ("downloading", None)]).await;
    assert_eq!(
        post_id(&app, &owner, "start-now", 999).await,
        StatusCode::NOT_FOUND
    );

    // Its own caps and sharing goal: checked, kept, and listed. It isn't sharing yet: nothing to stop.
    let put = |what: &'static str, body: serde_json::Value| {
        let (app, owner, id) = (&app, &owner, ids[1]);
        async move {
            call(
                app,
                Method::PUT,
                &format!("/api/v1/downloads/{id}/{what}"),
                Some(owner),
                Some(body),
            )
            .await
            .status()
        }
    };
    assert_eq!(
        put(
            "limits",
            json!({ "download_limit": 500, "upload_limit": -5 })
        )
        .await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        put(
            "limits",
            json!({ "download_limit": 500, "upload_limit": 50 })
        )
        .await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        put(
            "sharing",
            json!({ "seed_ratio": 101, "seed_minutes": null })
        )
        .await,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        put("sharing", json!({ "seed_ratio": 1.5, "seed_minutes": 0 })).await,
        StatusCode::NO_CONTENT
    );
    let second = list(&app, &owner).await["downloads"]
        .as_array()
        .unwrap()
        .iter()
        .find(|d| d["id"] == ids[1])
        .unwrap()
        .clone();
    assert_eq!(
        (&second["download_limit"], &second["upload_limit"]),
        (&json!(500), &json!(50))
    );
    assert_eq!(
        (&second["seed_ratio"], &second["seed_minutes"]),
        (&json!(1.5), &json!(0))
    );
    assert_eq!(
        post_id(&app, &owner, "stop-sharing", ids[1]).await,
        StatusCode::BAD_REQUEST
    );
    let unknown = call(
        &app,
        Method::PUT,
        "/api/v1/downloads/999/limits",
        Some(&owner),
        Some(json!({ "download_limit": 1 })),
    )
    .await;
    assert_eq!(unknown.status(), StatusCode::NOT_FOUND);
    settles_at([("waiting", Some(1)), ("downloading", None)]).await;

    // No limit: both run.
    settings(json!({ "max_active": 0 })).await;
    settles_at([("downloading", None), ("downloading", None)]).await;
}

#[tokio::test]
async fn downloads_added_at_the_same_moment_each_fetch_their_own_files() {
    let dir = tempfile::tempdir().unwrap();
    let (app, state, _data, _downloads) =
        app_with_engine(SocketAddr::from(([127, 0, 0, 1], 9))).await;
    let owner = setup_owner(&app).await;
    let spawner = librqbit::spawn_utils::BlockingSpawner::new(2);
    let mut adding = Vec::new();
    for n in 0..8 {
        let file = dir.path().join(format!("{n}.mkv"));
        std::fs::write(&file, n.to_string().repeat(40_000)).unwrap();
        let options = librqbit::CreateTorrentOptions {
            name: None,
            trackers: vec![],
            piece_length: Some(262_144),
        };
        let torrent = librqbit::create_torrent(&file, options, &spawner)
            .await
            .unwrap();
        let request = axum::http::Request::builder()
            .method(Method::POST)
            .uri("/api/v1/downloads/torrent")
            .header("authorization", format!("Bearer {owner}"))
            .header("content-type", "application/x-bittorrent")
            .body(axum::body::Body::from(torrent.as_bytes().unwrap().to_vec()))
            .unwrap();
        adding.push(tower::ServiceExt::oneshot(app.clone(), request));
    }
    for (n, response) in futures_util::future::join_all(adding)
        .await
        .into_iter()
        .enumerate()
    {
        let response = response.unwrap();
        assert_eq!(response.status(), StatusCode::CREATED);
        let id = json(response).await["id"].as_i64().unwrap();
        let mut files = Vec::new();
        for _ in 0..200 {
            if let Ok(found) = state.torrents.torrent_files(id).await {
                files = found;
                break;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        let names: Vec<_> = files.iter().map(|f| f.name.clone()).collect();
        assert_eq!(names, [format!("{n}.mkv")], "download {id}");
    }
}

#[tokio::test]
async fn watches_a_folder_guards_the_disk_and_removes_what_is_done() {
    let seed_dir = tempfile::tempdir().unwrap();
    let (_session, _, torrent, _) =
        seed_file(seed_dir.path(), "Watched.mkv", b"watched".repeat(40_000)).await;
    let (app, state, _data, _downloads) =
        app_with_engine(SocketAddr::from(([127, 0, 0, 1], 9))).await;
    let owner = setup_owner(&app).await;
    let put = |body: serde_json::Value| {
        let (app, owner) = (app.clone(), owner.clone());
        async move {
            call(
                &app,
                Method::PUT,
                "/api/v1/settings/downloads",
                Some(&owner),
                Some(body),
            )
            .await
            .status()
        }
    };

    // Bad values change nothing.
    for bad in [
        json!({ "speed_schedule": "F" }),
        json!({ "watch_folder": "relative" }),
        json!({ "watch_folder": "/no/such/folder/here" }),
        json!({ "min_free_gb": -1 }),
        json!({ "rss_minutes": 4 }),
        json!({ "rss_minutes": 1441 }),
    ] {
        assert_eq!(put(bad.clone()).await, StatusCode::BAD_REQUEST, "{bad}");
    }
    let rss = || lithium_server::acquire::torrents::rss_minutes(&state.db);
    assert_eq!(
        rss().await.unwrap(),
        15,
        "checks every 15 minutes unless set"
    );
    assert_eq!(put(json!({ "rss_minutes": 60 })).await, StatusCode::OK);
    assert_eq!(rss().await.unwrap(), 60);

    // A .torrent saved in the watch folder is added, with no library; junk is set aside.
    let watched = tempfile::tempdir().unwrap();
    std::fs::write(watched.path().join("a.torrent"), &torrent).unwrap();
    std::fs::write(watched.path().join("junk.torrent"), b"nope").unwrap();
    std::fs::write(watched.path().join("notes.txt"), b"left alone").unwrap();
    assert_eq!(
        put(json!({ "watch_folder": watched.path() })).await,
        StatusCode::OK
    );
    state.torrents.automate().await.unwrap();
    let mut names: Vec<String> = std::fs::read_dir(watched.path())
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    assert_eq!(
        names,
        ["a.torrent.added", "junk.torrent.invalid", "notes.txt"]
    );
    let view = list(&app, &owner).await;
    assert_eq!(view["downloads"].as_array().unwrap().len(), 1, "{view}");
    assert!(view["downloads"][0]["wanted_id"].is_null());
    // Scanning again adds nothing more.
    state.torrents.automate().await.unwrap();
    assert_eq!(
        list(&app, &owner).await["downloads"]
            .as_array()
            .unwrap()
            .len(),
        1
    );

    // Under the minimum free space, downloads wait; above it, they run again.
    assert_eq!(put(json!({ "min_free_gb": 100_000 })).await, StatusCode::OK);
    let settle = || async {
        for _ in 0..50 {
            state.torrents.tick().await.unwrap();
            let view = list(&app, &owner).await;
            if view["downloads"][0]["state"] != "queued" {
                return view;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        list(&app, &owner).await
    };
    let view = settle().await;
    assert_eq!(view["low_disk"], true);
    assert_eq!(view["downloads"][0]["state"], "waiting", "{view}");
    assert_eq!(put(json!({ "min_free_gb": 0 })).await, StatusCode::OK);
    let view = settle().await;
    assert_eq!(view["low_disk"], false);
    assert_ne!(view["downloads"][0]["state"], "waiting", "{view}");

    // Done (seeded and in a library): removed once asked to, files kept.
    let done = sqlx::query_scalar::<_, i64>(
        "INSERT INTO downloads (info_hash, name, source, state, added_at, completed_at, imported_at, files_removed_at)
         VALUES ('dddd', 'Done', 'magnet:?x', 'completed', '2026-01-01T00:00:00Z', '2026-01-01T01:00:00Z', '2026-01-01T01:00:00Z', '2026-01-01T02:00:00Z')
         RETURNING id",
    )
    .fetch_one(&state.db)
    .await
    .unwrap();
    let ids = || async {
        list(&app, &owner).await["downloads"]
            .as_array()
            .unwrap()
            .iter()
            .map(|d| d["id"].as_i64().unwrap())
            .collect::<Vec<_>>()
    };
    // An indexer may decide for its own: one says they leave, another that they stay.
    sqlx::query(
        "INSERT INTO indexers (id, name, kind, url, created_at, remove_when_done) VALUES
           (90, 'Leaves', 'torznab', 'http://127.0.0.1:9', '2026-01-01T00:00:00Z', 1),
           (91, 'Stays', 'torznab', 'http://127.0.0.1:9', '2026-01-01T00:00:00Z', 0)",
    )
    .execute(&state.db)
    .await
    .unwrap();
    let from = |hash: &'static str, indexer: i64| {
        let db = state.db.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO downloads (info_hash, name, source, state, added_at, completed_at, imported_at, indexer_id, files_removed_at)
                 VALUES (?, ?, 'magnet:?x', 'completed', '2026-01-01T00:00:00Z', '2026-01-01T01:00:00Z', '2026-01-01T01:00:00Z', ?, '2026-01-01T02:00:00Z')
                 RETURNING id",
            )
            .bind(hash)
            .bind(hash)
            .bind(indexer)
            .fetch_one(&db)
            .await
            .unwrap()
        }
    };
    let leaves = from("eeee", 90).await;
    let stays = from("ffff", 91).await;
    state.torrents.automate().await.unwrap();
    assert!(ids().await.contains(&done), "kept while off");
    assert!(!ids().await.contains(&leaves), "its indexer says it leaves");
    assert!(ids().await.contains(&stays));
    assert_eq!(
        put(json!({ "remove_when_done": true })).await,
        StatusCode::OK
    );
    state.torrents.automate().await.unwrap();
    assert!(!ids().await.contains(&done));
    assert!(ids().await.contains(&stays), "its indexer keeps it");
    assert_eq!(ids().await.len(), 2, "the unfinished one stays");
    sqlx::query("DELETE FROM downloads WHERE id = ?")
        .bind(stays)
        .execute(&state.db)
        .await
        .unwrap();

    // The weekly schedule: an hour marked limited turns "Limit speed" on, full speed turns it
    // off, and no transfer holds every download.
    let week = |now: char| {
        use chrono::{Datelike, Timelike};
        let at = chrono::Local::now();
        let hour = at.weekday().num_days_from_monday() as usize * 24 + at.hour() as usize;
        let schedule: String = (0..168)
            .map(|h| if h == hour { now } else { 'F' })
            .collect();
        json!({ "limit_schedule": true, "speed_schedule": schedule })
    };
    assert_eq!(put(week('L')).await, StatusCode::OK);
    state.torrents.tick().await.unwrap();
    let view = list(&app, &owner).await;
    assert_eq!(view["speed_limited"], true, "{view}");
    assert_eq!(view["schedule"]["mode"], "limited");
    assert!(view["schedule"]["until"].is_string());
    assert_eq!(put(week('F')).await, StatusCode::OK);
    state.torrents.tick().await.unwrap();
    assert_eq!(list(&app, &owner).await["speed_limited"], false);
    // In between, a switch by hand holds.
    assert_eq!(put(json!({ "speed_limited": true })).await, StatusCode::OK);
    state.torrents.tick().await.unwrap();
    assert_eq!(list(&app, &owner).await["speed_limited"], true);
    // No transfer: the unfinished download waits, and goes on after.
    assert_eq!(put(week('O')).await, StatusCode::OK);
    let view = settle().await;
    assert_eq!(view["schedule"]["mode"], "off");
    assert_eq!(view["downloads"][0]["state"], "waiting", "{view}");
    assert_eq!(
        put(json!({ "limit_schedule": false })).await,
        StatusCode::OK
    );
    let view = settle().await;
    assert!(view["schedule"].is_null());
    assert_ne!(view["downloads"][0]["state"], "waiting", "{view}");
}

#[tokio::test]
async fn marks_stalled_downloads_and_plays_music() {
    let seed_dir = tempfile::tempdir().unwrap();
    let (_session, _, torrent, _) =
        seed_file(seed_dir.path(), "01 - Track.flac", b"fLaC".repeat(100_000)).await;
    let (app, state, _data, _downloads) =
        app_with_engine(SocketAddr::from(([127, 0, 0, 1], 9))).await;
    let owner = setup_owner(&app).await;
    let request = axum::http::Request::builder()
        .method(Method::POST)
        .uri("/api/v1/downloads/torrent")
        .header("authorization", format!("Bearer {owner}"))
        .header("content-type", "application/x-bittorrent")
        .body(axum::body::Body::from(torrent))
        .unwrap();
    let response = tower::ServiceExt::oneshot(app.clone(), request)
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::CREATED);
    let id = json(response).await["id"].as_i64().unwrap();

    // Music is something to play.
    let files = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/downloads/{id}/files"),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(files[0]["audio"], true, "{files}");
    assert_eq!(files[0]["video"], false);
    assert_eq!(list(&app, &owner).await["downloads"][0]["playable"], true);

    // No peer for 40 minutes: stalled. Paused, it isn't.
    let stalled = || async { list(&app, &owner).await["downloads"][0]["stalled_minutes"].clone() };
    state.torrents.tick().await.unwrap();
    assert!(stalled().await.is_null(), "just added");
    sqlx::query("UPDATE downloads SET stalled_since = datetime('now', '-40 minutes') WHERE id = ?")
        .bind(id)
        .execute(&state.db)
        .await
        .unwrap();
    let mut events = state.events.subscribe();
    state.torrents.tick().await.unwrap();
    assert!(stalled().await.as_i64().unwrap() >= 40);
    let mut announced = false;
    while let Ok(event) = events.try_recv() {
        announced |= event.contains("\"download.stalled\"");
    }
    assert!(announced, "download.stalled published");
    let status = call(
        &app,
        Method::POST,
        &format!("/api/v1/downloads/{id}/pause"),
        Some(&owner),
        None,
    )
    .await
    .status();
    assert_eq!(status, StatusCode::NO_CONTENT);
    state.torrents.tick().await.unwrap();
    assert!(stalled().await.is_null());
}

#[tokio::test]
async fn a_finished_download_names_the_library_its_files_are_in() {
    let (app, state, _data, _downloads) =
        app_with_engine(SocketAddr::from(([127, 0, 0, 1], 9))).await;
    let owner = setup_owner(&app).await;
    let library = |name: &'static str, kind: &'static str| {
        let db = state.db.clone();
        async move {
            sqlx::query_scalar::<_, i64>(
                "INSERT INTO libraries (name, kind, created_at) VALUES (?, ?, '2026-01-01T00:00:00Z') RETURNING id",
            )
            .bind(name)
            .bind(kind)
            .fetch_one(&db)
            .await
            .unwrap()
        }
    };
    let (kids, films) = (
        library("Kids", "shows").await,
        library("Films", "movies").await,
    );
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO downloads (info_hash, name, source, state, added_at, completed_at, imported_at)
         VALUES ('eeee', 'Some.Movie.1995', 'magnet:?x', 'seeding', '2026-01-01T00:00:00Z', '2026-01-01T00:01:00Z', '2026-01-01T00:02:00Z') RETURNING id",
    )
    .fetch_one(&state.db)
    .await
    .unwrap();
    let path = "/Volumes/Media/Movies/Some Movie (1995)/Some Movie (1995).mkv";
    // The import recorded another library than the one the file is in.
    sqlx::query(
        "INSERT INTO imported_files (path, library_id, download_id, size, mtime, imported_at) VALUES (?, ?, ?, 1, 1, '2026-01-01T00:02:00Z')",
    )
    .bind(path)
    .bind(kids)
    .bind(id)
    .execute(&state.db)
    .await
    .unwrap();
    let name = || async { list(&app, &owner).await["downloads"][0]["library_name"].clone() };
    assert_eq!(name().await, "Kids", "not scanned yet: the planned library");

    let folder: i64 = sqlx::query_scalar(
        "INSERT INTO library_folders (library_id, path) VALUES (?, '/Volumes/Media/Movies') RETURNING id",
    )
    .bind(films)
    .fetch_one(&state.db)
    .await
    .unwrap();
    let item: i64 = sqlx::query_scalar(
        "INSERT INTO items (library_id, kind, title, sort_title, match_key, added_at, external_ids)
         VALUES (?, 'movie', 'Some Movie', 'Some Movie', 'movie:some movie', '2026-01-01T00:00:00Z', '{}') RETURNING id",
    )
    .bind(films)
    .fetch_one(&state.db)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO media_files (item_id, library_id, folder_id, path, size, modified_at, added_at)
         VALUES (?, ?, ?, ?, 1, 0, '2026-01-01T00:03:00Z')",
    )
    .bind(item)
    .bind(films)
    .bind(folder)
    .bind(path)
    .execute(&state.db)
    .await
    .unwrap();
    assert_eq!(name().await, "Films", "the library the file is in");
}
