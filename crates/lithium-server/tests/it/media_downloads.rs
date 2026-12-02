//! Downloading media: the server switch, each person's permission, links and files.

use crate::common;

use axum::Router;
use axum::http::{Method, StatusCode};
use common::{call, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};

async fn me(app: &Router, token: &str) -> Value {
    json(call(app, Method::GET, "/api/v1/me", Some(token), None).await).await
}

async fn allow_downloads(app: &Router, admin: &str, on: bool) {
    let response = call(
        app,
        Method::PUT,
        "/api/v1/settings/server",
        Some(admin),
        Some(json!({ "downloads": on })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(json(response).await["downloads"], on);
}

#[tokio::test]
async fn the_server_switch_and_each_persons_permission_decide() {
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (_, sam) = create_user(&app, &owner, "sam", "user").await;
    let (robin_id, robin) = create_user(&app, &owner, "robin", "user").await;
    let (friend_id, friend) = crate::users::remote_user(&state, "adam").await;

    // Off on a new server, for everyone.
    let settings = json(
        call(
            &app,
            Method::GET,
            "/api/v1/settings/server",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(settings["downloads"], false);
    assert_eq!(me(&app, &sam).await["can_download"], false);
    assert_eq!(
        me(&app, &sam).await["downloads"],
        true,
        "the household is allowed by default"
    );

    // Only admins turn it on.
    let response = call(
        &app,
        Method::PUT,
        "/api/v1/settings/server",
        Some(&sam),
        Some(json!({ "downloads": true })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    allow_downloads(&app, &owner, true).await;
    assert_eq!(me(&app, &sam).await["can_download"], true);
    assert_eq!(me(&app, &owner).await["can_download"], true);
    // A friend isn't, until allowed.
    assert_eq!(me(&app, &friend).await["can_download"], false);
    let allow = |id: i64, on: bool| {
        let (app, owner) = (app.clone(), owner.clone());
        async move {
            let response = call(
                &app,
                Method::PATCH,
                &format!("/api/v1/users/{id}"),
                Some(&owner),
                Some(json!({ "downloads": on })),
            )
            .await;
            assert_eq!(response.status(), StatusCode::OK);
            json(response).await
        }
    };
    assert_eq!(allow(friend_id, true).await["can_download"], true);
    assert_eq!(me(&app, &friend).await["can_download"], true);
    // Switched off for Robin.
    assert_eq!(allow(robin_id, false).await["downloads"], false);
    assert_eq!(me(&app, &robin).await["can_download"], false);
    // The server switch off: nobody.
    allow_downloads(&app, &owner, false).await;
    assert_eq!(me(&app, &friend).await["can_download"], false);
    assert_eq!(me(&app, &sam).await["can_download"], false);
}

/// Raw request through the router (headers and body as they are).
pub(crate) async fn raw(
    app: &Router,
    method: Method,
    uri: &str,
    token: Option<&str>,
    headers: &[(&str, &str)],
) -> axum::response::Response {
    use tower::ServiceExt;
    let mut request = axum::http::Request::builder().method(method).uri(uri);
    if let Some(token) = token {
        request = request.header("authorization", format!("Bearer {token}"));
    }
    for (name, value) in headers {
        request = request.header(*name, *value);
    }
    app.clone()
        .oneshot(request.body(axum::body::Body::empty()).unwrap())
        .await
        .unwrap()
}

async fn bytes(response: axum::response::Response) -> Vec<u8> {
    axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap()
        .to_vec()
}

async fn item_id(state: &lithium_server::AppState, kind: &str, title: &str) -> i64 {
    sqlx::query_scalar("SELECT id FROM items WHERE kind = ? AND title = ?")
        .bind(kind)
        .bind(title)
        .fetch_one(&state.db)
        .await
        .unwrap()
}

#[tokio::test]
async fn titles_download_as_files_and_collections_as_zips() {
    let movies = tempfile::tempdir().unwrap();
    let shows = tempfile::tempdir().unwrap();
    let movie_bytes: Vec<u8> = (0..20_000u32).map(|i| (i % 251) as u8).collect();
    std::fs::write(movies.path().join("Heat (1995).mkv"), &movie_bytes).unwrap();
    std::fs::write(movies.path().join("Saw (2004).mkv"), b"scary").unwrap();
    let season = shows.path().join("Cartoon/Season 1");
    std::fs::create_dir_all(&season).unwrap();
    std::fs::write(season.join("Cartoon - S01E01.mkv"), b"episode one").unwrap();
    std::fs::write(season.join("Cartoon - S01E02.mkv"), b"episode two").unwrap();

    let (state, _dir) = common::state().await;
    let mut state = state;
    state.media_downloads =
        std::sync::Arc::new(lithium_server::api::media_downloads::Links::with_lifetime(
            std::time::Duration::from_millis(1500),
        ));
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let mut libraries = Vec::new();
    for (kind, dir) in [("movies", &movies), ("shows", &shows)] {
        let id = common::create_library(&app, &owner, kind, dir.path()).await["id"]
            .as_i64()
            .unwrap();
        state.scanner.wait_idle(id).await;
        libraries.push(id);
    }
    let heat = item_id(&state, "movie", "Heat").await;
    let show = item_id(&state, "show", "Cartoon").await;
    let link = |token: String, id: i64| {
        let app = app.clone();
        async move {
            call(
                &app,
                Method::POST,
                &format!("/api/v1/items/{id}/download"),
                Some(&token),
                None,
            )
            .await
        }
    };

    // Off on the server: refused.
    assert_eq!(
        link(owner.clone(), heat).await.status(),
        StatusCode::FORBIDDEN
    );
    allow_downloads(&app, &owner, true).await;

    // A movie: its original bytes, named, with ranges, without other sign-in.
    let given = json(link(owner.clone(), heat).await).await;
    assert_eq!(given["name"], "Heat (1995).mkv");
    assert_eq!(given["files"], 1);
    assert_eq!(given["size"], movie_bytes.len());
    let url = given["url"].as_str().unwrap().to_owned();
    let response = raw(&app, Method::GET, &url, None, &[]).await;
    assert_eq!(response.status(), StatusCode::OK);
    let disposition = response.headers()["content-disposition"]
        .to_str()
        .unwrap()
        .to_owned();
    assert!(
        disposition.starts_with("attachment; filename=\"Heat (1995).mkv\""),
        "{disposition}"
    );
    assert_eq!(bytes(response).await, movie_bytes);
    let part = raw(&app, Method::GET, &url, None, &[("range", "bytes=10-19")]).await;
    assert_eq!(part.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(bytes(part).await, movie_bytes[10..20]);

    // A show: one ZIP with its season's folder.
    let given = json(link(owner.clone(), show).await).await;
    assert_eq!(given["name"], "Cartoon.zip");
    assert_eq!(given["files"], 2);
    let response = raw(&app, Method::GET, given["url"].as_str().unwrap(), None, &[]).await;
    assert_eq!(response.headers()["content-type"], "application/zip");
    let archive = bytes(response).await;
    let names = unzip_names(&archive);
    if let Some(names) = names {
        assert_eq!(
            names,
            [
                "Cartoon/Season 01/Cartoon - S01E01.mkv",
                "Cartoon/Season 01/Cartoon - S01E02.mkv"
            ]
        );
    }

    // A kid limited to 12: the rated movie is hidden, the rated episode is left out.
    sqlx::query("UPDATE items SET min_age = CASE WHEN kind = 'show' THEN 7 ELSE 16 END WHERE title IN ('Saw', 'Cartoon') OR (kind = 'episode' AND index_number = 2)")
        .execute(&state.db)
        .await
        .unwrap();
    let (kid_id, kid) = create_user(&app, &owner, "kid", "user").await;
    call(
        &app,
        Method::PATCH,
        &format!("/api/v1/users/{kid_id}"),
        Some(&owner),
        Some(json!({ "max_age": 12 })),
    )
    .await;
    call(
        &app,
        Method::PUT,
        &format!("/api/v1/users/{kid_id}/libraries"),
        Some(&owner),
        Some(json!({ "library_ids": libraries })),
    )
    .await;
    let saw = item_id(&state, "movie", "Saw").await;
    assert_eq!(link(kid.clone(), saw).await.status(), StatusCode::NOT_FOUND);
    let given = json(link(kid.clone(), show).await).await;
    assert_eq!(given["files"], 1, "{given}");

    // Unknown and expired links.
    assert_eq!(
        raw(&app, Method::GET, "/api/v1/download/nope", None, &[])
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    tokio::time::sleep(std::time::Duration::from_millis(1600)).await;
    assert_eq!(
        raw(&app, Method::GET, &url, None, &[]).await.status(),
        StatusCode::NOT_FOUND
    );
}

/// The archive's entries, checked with `unzip -t` (None when unzip isn't installed).
fn unzip_names(archive: &[u8]) -> Option<Vec<String>> {
    let file = tempfile::NamedTempFile::new().unwrap();
    std::fs::write(file.path(), archive).unwrap();
    let test = std::process::Command::new("unzip")
        .arg("-t")
        .arg(file.path())
        .output()
        .ok()?;
    assert!(
        test.status.success(),
        "{}",
        String::from_utf8_lossy(&test.stdout)
    );
    let list = std::process::Command::new("unzip")
        .arg("-Z1")
        .arg(file.path())
        .output()
        .ok()?;
    Some(
        String::from_utf8_lossy(&list.stdout)
            .lines()
            .map(str::to_owned)
            .collect(),
    )
}

#[tokio::test]
async fn a_library_can_turn_downloads_off() {
    let movies = tempfile::tempdir().unwrap();
    std::fs::write(movies.path().join("Heat (1995).mkv"), b"heat").unwrap();
    let (state, _dir) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    let library = common::create_library(&app, &owner, "movies", movies.path()).await;
    let library_id = library["id"].as_i64().unwrap();
    assert_eq!(library["allow_downloads"], true, "on for a new library");
    let access = format!("/api/v1/libraries/{library_id}/access");
    call(
        &app,
        Method::PUT,
        &access,
        Some(&owner),
        Some(json!({ "user_ids": [sam_id] })),
    )
    .await;
    state.scanner.wait_idle(library_id).await;
    let heat = item_id(&state, "movie", "Heat").await;
    allow_downloads(&app, &owner, true).await;

    let can = |token: String| {
        let app = app.clone();
        async move {
            let item = json(
                call(
                    &app,
                    Method::GET,
                    &format!("/api/v1/items/{heat}"),
                    Some(&token),
                    None,
                )
                .await,
            )
            .await;
            let link = call(
                &app,
                Method::POST,
                &format!("/api/v1/items/{heat}/download"),
                Some(&token),
                None,
            )
            .await;
            (item["can_download"].clone(), link.status())
        }
    };
    assert_eq!(can(sam.clone()).await, (json!(true), StatusCode::OK));

    // Off for the library: refused for everyone, admins included (as the server switch).
    let uri = format!("/api/v1/libraries/{library_id}");
    let response = call(
        &app,
        Method::PATCH,
        &uri,
        Some(&owner),
        Some(json!({ "allow_downloads": false })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(json(response).await["allow_downloads"], false);
    assert_eq!(
        can(sam.clone()).await,
        (json!(false), StatusCode::FORBIDDEN)
    );
    assert_eq!(
        can(owner.clone()).await,
        (json!(false), StatusCode::FORBIDDEN)
    );

    // Back on, but the server switch off: the item says so too.
    call(
        &app,
        Method::PATCH,
        &uri,
        Some(&owner),
        Some(json!({ "allow_downloads": true })),
    )
    .await;
    allow_downloads(&app, &owner, false).await;
    assert_eq!(
        can(sam.clone()).await,
        (json!(false), StatusCode::FORBIDDEN)
    );

    // Everything allowed, but no file on disk (a title a streaming library plays from
    // torrents): no download offered, and none given.
    allow_downloads(&app, &owner, true).await;
    assert_eq!(can(sam.clone()).await, (json!(true), StatusCode::OK));
    sqlx::query("DELETE FROM media_files WHERE item_id = ?")
        .bind(heat)
        .execute(&state.db)
        .await
        .unwrap();
    assert_eq!(can(sam).await, (json!(false), StatusCode::NOT_FOUND));
}
