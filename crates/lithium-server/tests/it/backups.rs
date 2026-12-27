//! Server backups: running one, keeping the last N, restoring a whole server.

use crate::common;

use std::time::Duration;

use lithium_server::AppState;
use lithium_server::backup::{self, Settings, dest};

/// Points backups at `folder` with `keep`.
async fn backups_into(state: &AppState, folder: &std::path::Path, keep: u32) {
    let settings = Settings {
        destination: dest::Config::Folder {
            path: folder.to_string_lossy().into(),
        },
        keep,
        ..Settings::default_for(&state.data_dir)
    };
    backup::save(state, &settings, None, None).await.unwrap();
}

/// Runs a backup now and waits for it to end.
async fn back_up(state: &AppState) {
    backup::start(state, backup::Reason::Asked).expect("not already running");
    for _ in 0..400 {
        if !backup::running() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    panic!("the backup didn't end");
}

#[tokio::test]
async fn back_up_now_writes_a_backup_and_records_the_run() {
    let (state, _dir) = common::state().await;
    let out = tempfile::tempdir().unwrap();
    backups_into(&state, out.path(), 7).await;
    back_up(&state).await;

    let last = backup::last_run(&state.db).await.unwrap().unwrap();
    assert!(last.ok, "{:?}", last.error);
    let listed = backup::list(&state).await.unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(Some(&listed[0].name), last.name.as_ref());
    assert!(listed[0].ours);
    let finished = state.jobs.list().finished;
    assert_eq!(finished[0].name, "Backup");
    assert_eq!(finished[0].outcome, "done");
    // Nothing left behind locally.
    let tmp = state.data_dir.join("backups-tmp");
    assert_eq!(std::fs::read_dir(tmp).unwrap().count(), 0);
}

#[tokio::test]
async fn keeps_the_last_n_of_this_server_only() {
    let (state, _dir) = common::state().await;
    let out = tempfile::tempdir().unwrap();
    let foreign = "lithium-backup-other-abcdef12-2020-01-01-000000.zip";
    std::fs::write(out.path().join(foreign), b"x").unwrap();
    backups_into(&state, out.path(), 2).await;
    for _ in 0..3 {
        back_up(&state).await;
        // Names carry the second they were made.
        tokio::time::sleep(Duration::from_millis(1100)).await;
    }
    let names: Vec<String> = backup::list(&state)
        .await
        .unwrap()
        .into_iter()
        .map(|b| b.name)
        .collect();
    assert_eq!(names.len(), 3, "{names:?}");
    assert!(names.contains(&foreign.to_owned()));
}

#[tokio::test]
async fn an_unreachable_destination_fails_and_says_why() {
    let (state, _dir) = common::state().await;
    let file = tempfile::NamedTempFile::new().unwrap();
    // A file where the folder should be.
    backups_into(&state, &file.path().join("sub"), 7).await;
    back_up(&state).await;
    let last = backup::last_run(&state.db).await.unwrap().unwrap();
    assert!(!last.ok);
    assert!(last.error.unwrap().contains("cannot"));
    assert_eq!(state.jobs.list().finished[0].outcome, "failed");
}

// ---- Through the API ----

use axum::http::{Method, StatusCode};
use common::{PASSWORD, call, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::json;

#[tokio::test]
async fn backups_are_for_managers_and_restore_is_open_only_before_setup() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    // No owner yet: a new server can be restored by whoever sets it up.
    let inspect = json!({});
    let response = call(
        &app,
        Method::POST,
        "/api/v1/server/restore/inspect",
        None,
        Some(inspect.clone()),
    )
    .await;
    assert_eq!(
        response.status(),
        StatusCode::BAD_REQUEST,
        "allowed, but nothing uploaded"
    );

    let owner = setup_owner(&app).await;
    let (_, admin) = create_user(&app, &owner, "admin", "admin").await;
    let (_, viewer) = create_user(&app, &owner, "viewer", "user").await;
    let anonymous = call(
        &app,
        Method::POST,
        "/api/v1/server/restore/inspect",
        None,
        Some(inspect.clone()),
    )
    .await;
    assert_eq!(anonymous.status(), StatusCode::UNAUTHORIZED);
    for (uri, method) in [
        ("/api/v1/server/restore/inspect", Method::POST),
        ("/api/v1/server/backups/settings", Method::GET),
        ("/api/v1/server/backups", Method::POST),
    ] {
        let response = call(&app, method, uri, Some(&viewer), Some(inspect.clone())).await;
        assert_eq!(response.status(), StatusCode::FORBIDDEN, "{uri}");
    }
    // Admins manage backups as the owner does.
    let managed = call(
        &app,
        Method::GET,
        "/api/v1/server/backups/settings",
        Some(&admin),
        None,
    )
    .await;
    assert_eq!(managed.status(), StatusCode::OK);
    let mine = call(
        &app,
        Method::GET,
        "/api/v1/server/backups/settings",
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(mine.status(), StatusCode::OK);
    let body = json(mine).await;
    assert_eq!(body["settings"]["keep"], 7);
    assert_eq!(body["settings"]["schedule"]["every"], "daily");
    assert_eq!(body["has_password"], false);
}

#[tokio::test]
async fn settings_refuse_nonsense_and_keep_secrets_out() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let mut body = json(
        call(
            &app,
            Method::GET,
            "/api/v1/server/backups/settings",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    let mut settings = body["settings"].take();
    settings["schedule"]["hour"] = json!(24);
    let response = call(
        &app,
        Method::PUT,
        "/api/v1/server/backups/settings",
        Some(&owner),
        Some(json!({ "settings": settings })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    settings["schedule"]["hour"] = json!(4);
    settings["destination"]["path"] = json!("relative/folder");
    let response = call(
        &app,
        Method::PUT,
        "/api/v1/server/backups/settings",
        Some(&owner),
        Some(json!({ "settings": settings })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    let out = tempfile::tempdir().unwrap();
    settings["destination"]["path"] = json!(out.path());
    let response = call(
        &app,
        Method::PUT,
        "/api/v1/server/backups/settings",
        Some(&owner),
        Some(json!({ "settings": settings, "password": "hunter22" })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    let text = common::text(response).await;
    assert!(!text.contains("hunter22"));
    assert!(text.contains("\"has_password\":true"));
}

/// Backs up through the API and waits for it.
async fn back_up_api(app: &axum::Router, token: &str) -> String {
    let response = call(
        app,
        Method::POST,
        "/api/v1/server/backups",
        Some(token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::ACCEPTED);
    // A minute: on a busy machine a backup takes more than 10 s.
    for _ in 0..2400 {
        if !backup::running() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    let listed = json(
        call(
            app,
            Method::GET,
            "/api/v1/server/backups",
            Some(token),
            None,
        )
        .await,
    )
    .await;
    listed[0]["name"].as_str().unwrap().to_owned()
}

#[tokio::test]
async fn download_and_verify_a_backup() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let out = tempfile::tempdir().unwrap();
    backups_into(&state, out.path(), 7).await;
    let name = back_up_api(&app, &owner).await;

    let verified = call(
        &app,
        Method::POST,
        &format!("/api/v1/server/backups/{name}/verify"),
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(verified.status(), StatusCode::OK);
    assert_eq!(
        json(verified).await["server_id"],
        state.identity.server_id.as_str()
    );

    let link = json(
        call(
            &app,
            Method::POST,
            &format!("/api/v1/server/backups/{name}/download"),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    let file = call(&app, Method::GET, link["url"].as_str().unwrap(), None, None).await;
    assert_eq!(file.status(), StatusCode::OK);
    let disposition = file.headers()["content-disposition"]
        .to_str()
        .unwrap()
        .to_owned();
    assert!(disposition.contains(&name));
    let bytes = common::text_bytes(file).await;
    assert_eq!(
        bytes.len() as u64,
        std::fs::metadata(out.path().join(&name)).unwrap().len()
    );

    let gone = call(
        &app,
        Method::POST,
        "/api/v1/server/backups/..%2Fsecrets.key/verify",
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(gone.status(), StatusCode::NOT_FOUND);
    let deleted = call(
        &app,
        Method::DELETE,
        &format!("/api/v1/server/backups/{name}"),
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(deleted.status(), StatusCode::NO_CONTENT);
    assert!(!out.path().join(&name).exists());
}

// ---- A whole server, restored on another "machine" ----

use std::net::{IpAddr, Ipv4Addr};

use lithium_server::config::{Config, LogFormat};

fn config(data_dir: &std::path::Path, port: u16) -> Config {
    Config {
        data_dir: data_dir.to_path_buf(),
        data_dir_source: lithium_server::config::DataDirSource::Flag,
        config_file: None,
        host: IpAddr::V4(Ipv4Addr::LOCALHOST),
        port,
        ui_dir: None,
        log: "warn".into(),
        log_format: LogFormat::Pretty,
        ffprobe: "ffprobe".into(),
        discovery: false,
        ffmpeg: "ffmpeg".into(),
        hardware_acceleration: lithium_server::config::HardwareAcceleration::None,
        max_transcodes: 1,
        manager_secret: None,
    }
}

fn free_port() -> u16 {
    std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port()
}

async fn wait(base: &str) {
    for _ in 0..400 {
        if reqwest::get(format!("{base}/health")).await.is_ok() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("the server didn't start");
}

#[tokio::test]
async fn a_whole_server_moves_to_another_machine() {
    // The old server: an owner, a library, watch progress, a playlist, a share's password.
    let (old, _old_dir) = common::state().await;
    let app = build_router(old.clone(), None);
    let owner = setup_owner(&app).await;
    let media = tempfile::tempdir().unwrap();
    let movies = media.path().join("Movies");
    std::fs::create_dir_all(&movies).unwrap();
    let library = common::create_library(&app, &owner, "movies", &movies).await;
    let _ = library;
    let sealed = old.shares.secrets.seal("share password").unwrap();
    // The title goes in a library without folders: no scan runs there to drop a title with no file.
    for statement in [
        "INSERT INTO libraries (id, name, kind, created_at) VALUES (50, 'Kept', 'movies', 'x')",
        "INSERT INTO items (id, library_id, kind, title, sort_title, match_key, added_at)
         VALUES (100, 50, 'movie', 'Alien', 'alien', 'alien', 'x')",
        "INSERT INTO user_item_state (user_id, item_id, position) SELECT id, 100, 61 FROM users",
        "INSERT INTO playlists (owner_id, name, created_at, updated_at) SELECT id, 'Road trip', 'x', 'x' FROM users",
    ] {
        sqlx::query(statement).execute(&old.db).await.unwrap();
    }
    sqlx::query("INSERT INTO network_shares (name, host, share, username, secret, created_at) VALUES ('NAS', 'nas.local', 'media', 'me', ?, 'x')")
        .bind(&sealed)
        .execute(&old.db)
        .await
        .unwrap();
    // Artwork too: a 20 MB backup, streamed up to the new server.
    std::fs::create_dir_all(old.data_dir.join("images/100")).unwrap();
    let noise: Vec<u8> = (0..20_000_000).map(|_| rand::random::<u8>()).collect();
    std::fs::write(old.data_dir.join("images/100/poster.jpg"), &noise).unwrap();
    let out = tempfile::tempdir().unwrap();
    backups_into(&old, out.path(), 7).await;
    let mut settings = backup::settings(&old).await.unwrap();
    settings.parts.artwork = true;
    backup::save(&old, &settings, None, None).await.unwrap();
    let name = back_up_api(&app, &owner).await;
    assert!(std::fs::metadata(out.path().join(&name)).unwrap().len() > 15_000_000);

    // The new machine: a fresh server, its media somewhere else.
    let moved = media.path().join("Films");
    std::fs::rename(&movies, &moved).unwrap();
    let new_dir = tempfile::tempdir().unwrap();
    let port = free_port();
    let base = format!("http://127.0.0.1:{port}/api/v1");
    let server = lithium_server::run_until(config(new_dir.path(), port), std::future::pending());
    let client = reqwest::Client::new();
    let restore = async {
        wait(&base).await;
        let file = std::fs::read(out.path().join(&name)).unwrap();
        let uploaded = client
            .put(format!("{base}/server/restore/upload"))
            .body(file)
            .send()
            .await
            .unwrap();
        assert_eq!(uploaded.status(), StatusCode::NO_CONTENT);
        let inspected: serde_json::Value = client
            .post(format!("{base}/server/restore/inspect"))
            .json(&json!({}))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(inspected["same_server"], false);
        let folders = inspected["folders"].as_array().unwrap();
        assert_eq!(folders.len(), 1);
        assert_eq!(folders[0]["found"], false, "the folder moved");
        let applied = client
            .post(format!("{base}/server/restore/apply"))
            .json(&json!({ "remaps": [{ "from": folders[0]["path"], "to": moved }] }))
            .send()
            .await
            .unwrap();
        assert_eq!(applied.status(), StatusCode::ACCEPTED);
    };
    let (exit, ()) = tokio::join!(server, restore);
    assert_eq!(
        exit.unwrap(),
        lithium_server::Exit::Restart,
        "the server asks to be started again"
    );

    // What the restart brings in (checked before it, as the new server's first scan drops this
    // test's title, which has no file).
    let staged = new_dir.path().join("restore/staged");
    let db = backup::open_file(&staged.join("lithium.db")).await.unwrap();
    let progress: f64 = sqlx::query_scalar("SELECT position FROM user_item_state")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(progress, 61.0);
    let playlist: String = sqlx::query_scalar("SELECT name FROM playlists")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(playlist, "Road trip");
    let secret: String = sqlx::query_scalar("SELECT secret FROM network_shares")
        .fetch_one(&db)
        .await
        .unwrap();
    db.close().await;
    let secrets = lithium_server::share::secrets::Secrets::new(&staged);
    assert_eq!(secrets.open(&secret).unwrap(), "share password");
    assert_eq!(
        std::fs::read(staged.join("images/100/poster.jpg")).unwrap(),
        noise
    );

    // Started again: the restore finishes, and it is the old server.
    let server = lithium_server::run_until(config(new_dir.path(), port), std::future::pending());
    let checks = async {
        wait(&base).await;
        let health: serde_json::Value = reqwest::get(format!("{base}/health"))
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(health["server_id"], old.identity.server_id.as_str());
        assert_eq!(health["public_key"], old.identity.public_key.as_str());
        let me = client
            .get(format!("{base}/me"))
            .bearer_auth(&owner)
            .send()
            .await
            .unwrap();
        assert_eq!(me.status(), StatusCode::OK, "signed-in apps stay signed in");
        let login = client
            .post(format!("{base}/auth/login"))
            .json(&json!({ "username": "owner", "password": PASSWORD }))
            .send()
            .await
            .unwrap();
        assert_eq!(login.status(), StatusCode::OK);
        let libraries: serde_json::Value = client
            .get(format!("{base}/libraries"))
            .bearer_auth(&owner)
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let movies = libraries
            .as_array()
            .unwrap()
            .iter()
            .find(|l| l["name"] != "Kept")
            .unwrap();
        assert_eq!(movies["folders"][0], moved.to_string_lossy().as_ref());
    };
    tokio::select! {
        _ = server => panic!("the server stopped"),
        () = checks => {}
    }
    assert!(
        std::fs::read_dir(new_dir.path())
            .unwrap()
            .flatten()
            .any(|e| e
                .file_name()
                .to_string_lossy()
                .starts_with("before-restore-")),
        "the replaced files are kept"
    );
}
