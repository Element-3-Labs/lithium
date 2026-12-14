use crate::common;

use axum::http::{Method, StatusCode};
use common::{call, create_library, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::json;

#[tokio::test]
async fn admin_manages_libraries() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let media = tempfile::tempdir().unwrap();
    let other = tempfile::tempdir().unwrap();

    let library = create_library(&app, &owner, "movies", media.path()).await;
    let id = library["id"].as_i64().unwrap();
    assert_eq!(library["kind"], "movies");
    assert_eq!(library["folders"], json!([media.path()]));
    // A new library replaces older versions after an upgrade (only files Lithium imported).
    assert_eq!(library["replace_upgrades"], true);
    state.scanner.wait_idle(id).await;

    let uri = format!("/api/v1/libraries/{id}");
    let read = json(call(&app, Method::GET, &uri, Some(&owner), None).await).await;
    assert_eq!(read["scanning"], false);
    assert!(read["last_scan_at"].is_string());

    let patch = json!({ "name": "Films", "folders": [media.path(), other.path()] });
    let updated = json(call(&app, Method::PATCH, &uri, Some(&owner), Some(patch)).await).await;
    assert_eq!(updated["name"], "Films");
    assert_eq!(updated["folders"].as_array().unwrap().len(), 2);

    let list = json(call(&app, Method::GET, "/api/v1/libraries", Some(&owner), None).await).await;
    assert_eq!(list.as_array().unwrap().len(), 1);

    std::fs::write(media.path().join("Heat (1995).mkv"), "").unwrap();
    let response = call(&app, Method::DELETE, &uri, Some(&owner), None).await;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    assert!(
        media.path().join("Heat (1995).mkv").exists(),
        "delete must not touch files"
    );
    let response = call(&app, Method::GET, &uri, Some(&owner), None).await;
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn invalid_libraries_are_rejected() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;

    let missing = json!({ "name": "X", "kind": "movies", "folders": ["/does/not/exist"] });
    let response = call(
        &app,
        Method::POST,
        "/api/v1/libraries",
        Some(&owner),
        Some(missing),
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    assert!(
        json(response).await["detail"]
            .as_str()
            .unwrap()
            .contains("/does/not/exist")
    );

    let bad_kind = json!({ "name": "X", "kind": "podcasts", "folders": ["/"] });
    let response = call(
        &app,
        Method::POST,
        "/api/v1/libraries",
        Some(&owner),
        Some(bad_kind),
    )
    .await;
    assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);

    // A folder the server isn't allowed to read (macOS privacy, permissions): said plainly.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let locked = _dir.path().join("locked");
        std::fs::create_dir(&locked).unwrap();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
        let body = json!({ "name": "X", "kind": "movies", "folders": [locked] });
        let response = call(
            &app,
            Method::POST,
            "/api/v1/libraries",
            Some(&owner),
            Some(body),
        )
        .await;
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let detail = json(response).await["detail"].as_str().unwrap().to_owned();
        assert!(detail.contains("isn't allowed to read"), "{detail}");
    }

    let no_folders = json!({ "name": "X", "kind": "movies", "folders": [] });
    let response = call(
        &app,
        Method::POST,
        "/api/v1/libraries",
        Some(&owner),
        Some(no_folders),
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn users_only_see_granted_libraries() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (kid_id, kid) = create_user(&app, &owner, "kid", "user").await;
    let media = tempfile::tempdir().unwrap();
    std::fs::write(media.path().join("Up (2009).mkv"), "").unwrap();
    let id = create_library(&app, &owner, "movies", media.path()).await["id"]
        .as_i64()
        .unwrap();
    let uri = format!("/api/v1/libraries/{id}");

    let response = call(
        &app,
        Method::POST,
        "/api/v1/libraries",
        Some(&kid),
        Some(json!({})),
    )
    .await;
    assert!(matches!(
        response.status(),
        StatusCode::FORBIDDEN | StatusCode::UNPROCESSABLE_ENTITY
    ));
    let body = json!({ "name": "X", "kind": "movies", "folders": [media.path()] });
    let response = call(
        &app,
        Method::POST,
        "/api/v1/libraries",
        Some(&kid),
        Some(body),
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);

    let list = json(call(&app, Method::GET, "/api/v1/libraries", Some(&kid), None).await).await;
    assert_eq!(list, json!([]));
    assert_eq!(
        call(&app, Method::GET, &uri, Some(&kid), None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    let items_uri = format!("{uri}/items");
    assert_eq!(
        call(&app, Method::GET, &items_uri, Some(&kid), None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );

    let access_uri = format!("{uri}/access");
    let grant = json!({ "user_ids": [kid_id, kid_id] });
    let granted = json(call(&app, Method::PUT, &access_uri, Some(&owner), Some(grant)).await).await;
    assert_eq!(granted["user_ids"], json!([kid_id]));
    let read = json(call(&app, Method::GET, &access_uri, Some(&owner), None).await).await;
    assert_eq!(read["user_ids"], json!([kid_id]));

    let list = json(call(&app, Method::GET, "/api/v1/libraries", Some(&kid), None).await).await;
    assert_eq!(list.as_array().unwrap().len(), 1);
    assert_eq!(
        call(&app, Method::GET, &uri, Some(&kid), None)
            .await
            .status(),
        StatusCode::OK
    );
    assert_eq!(
        call(&app, Method::GET, &access_uri, Some(&kid), None)
            .await
            .status(),
        StatusCode::FORBIDDEN
    );

    let unknown = json!({ "user_ids": [9999] });
    let response = call(&app, Method::PUT, &access_uri, Some(&owner), Some(unknown)).await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    let still = json(call(&app, Method::GET, &access_uri, Some(&owner), None).await).await;
    assert_eq!(
        still["user_ids"],
        json!([kid_id]),
        "failed update must not change grants"
    );
}

#[tokio::test]
async fn folder_picker_lists_visible_subdirectories() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (_, kid) = create_user(&app, &owner, "kid", "user").await;
    let root = tempfile::tempdir().unwrap();
    for dir in ["Movies", "music", ".hidden"] {
        std::fs::create_dir(root.path().join(dir)).unwrap();
    }
    std::fs::write(root.path().join("file.txt"), "").unwrap();

    let uri = format!("/api/v1/filesystem?path={}", root.path().display());
    let listing = json(call(&app, Method::GET, &uri, Some(&owner), None).await).await;
    let names: Vec<&str> = listing["directories"]
        .as_array()
        .unwrap()
        .iter()
        .map(|d| d["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["Movies", "music"]);
    assert_eq!(
        listing["parent"],
        root.path().parent().unwrap().to_str().unwrap()
    );
    assert_eq!(
        listing["directories"][0]["path"],
        root.path().join("Movies").to_str().unwrap()
    );

    let file_uri = format!(
        "/api/v1/filesystem?path={}",
        root.path().join("file.txt").display()
    );
    assert_eq!(
        call(&app, Method::GET, &file_uri, Some(&owner), None)
            .await
            .status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        call(&app, Method::GET, &uri, Some(&kid), None)
            .await
            .status(),
        StatusCode::FORBIDDEN
    );
    // A folder the server can't read is listed, with the reason (root reads everything).
    #[cfg(unix)]
    if unsafe { libc::geteuid() } != 0 {
        use std::os::unix::fs::PermissionsExt;
        let locked = root.path().join("Locked");
        std::fs::create_dir(&locked).unwrap();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
        let listing = json(call(&app, Method::GET, &uri, Some(&owner), None).await).await;
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();
        let dirs = listing["directories"].as_array().unwrap();
        let locked = dirs.iter().find(|d| d["name"] == "Locked").unwrap();
        assert!(
            locked["unavailable"]
                .as_str()
                .unwrap()
                .contains("isn’t allowed")
        );
        assert!(dirs.iter().find(|d| d["name"] == "Movies").unwrap()["unavailable"].is_null());
    }
    let home = call(&app, Method::GET, "/api/v1/filesystem", Some(&owner), None).await;
    assert_eq!(home.status(), StatusCode::OK);
}

#[tokio::test]
async fn libraries_report_statistics() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let media = tempfile::tempdir().unwrap();
    for (name, bytes) in [
        ("Up (2009).mkv", 100),
        ("Heat (1995).mkv", 200),
        ("Alien (1979).mkv", 300),
    ] {
        std::fs::write(media.path().join(name), vec![0u8; bytes]).unwrap();
    }
    let id = create_library(&app, &owner, "movies", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(id).await;

    let library = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/libraries/{id}"),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    let stats = &library["stats"];
    assert_eq!(stats["item_count"], 3);
    assert_eq!(stats["file_count"], 3);
    assert_eq!(stats["total_size"], 600);
    assert_eq!(
        stats["metadata_pending"], 3,
        "no TMDB key: movies stay pending"
    );
    assert_eq!(
        stats["metadata_fetching"], 3,
        "no TMDB key: movies stay pending"
    );
    assert_eq!(
        stats["metadata_waiting_key"], 3,
        "no TMDB key: they wait for one"
    );
    let samples = stats["samples"].as_array().unwrap();
    assert_eq!(samples.len(), 3);
    assert!(
        samples
            .iter()
            .all(|s| s["title"].is_string() && s["poster_url"].is_null())
    );
}

#[tokio::test]
async fn a_library_has_the_icon_chosen_or_its_kinds() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let folder = tempfile::tempdir().unwrap();
    let made = call(
        &app,
        Method::POST,
        "/api/v1/libraries",
        Some(&owner),
        Some(json!({ "name": "Dessins animés", "kind": "movies", "folders": [folder.path()], "icon": "popcorn" })),
    )
    .await;
    assert_eq!(made.status(), StatusCode::CREATED);
    let library = json(made).await;
    assert_eq!(library["icon"], "popcorn");
    let uri = format!("/api/v1/libraries/{}", library["id"]);
    let patch = |body| call(&app, Method::PATCH, &uri, Some(&owner), Some(body));

    assert_eq!(
        json(patch(json!({ "icon": "baby" })).await).await["icon"],
        "baby"
    );
    // Absent: kept.
    assert_eq!(
        json(patch(json!({ "name": "Kids" })).await).await["icon"],
        "baby"
    );
    // Null: back to the kind's icon.
    assert!(json(patch(json!({ "icon": null })).await).await["icon"].is_null());
    for bad in [json!("Film!"), json!("a".repeat(41)), json!("pop corn")] {
        let refused = patch(json!({ "icon": bad })).await;
        assert_eq!(refused.status(), StatusCode::BAD_REQUEST, "{bad}");
    }
    let listed = json(call(&app, Method::GET, "/api/v1/libraries", Some(&owner), None).await).await;
    assert!(listed[0]["icon"].is_null());
}
