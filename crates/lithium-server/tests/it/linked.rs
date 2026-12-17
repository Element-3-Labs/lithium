//! Linked servers: Den shares libraries with the Home server, whose people see them in their own.
use crate::common;
use crate::federation::Server;

use axum::http::{Method, StatusCode};
use serde_json::{Value, json};
use tempfile::TempDir;

/// A library `name` of `kind` with `files` (paths in it; videos made with ffmpeg when `real`).
pub(crate) async fn library(
    server: &Server,
    name: &str,
    kind: &str,
    files: &[&str],
    real: bool,
) -> (i64, TempDir) {
    let dir = tempfile::tempdir().unwrap();
    for file in files {
        let path = dir.path().join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        if !(real && common::sample_video(&path)) {
            std::fs::write(&path, b"not really a video").unwrap();
        }
    }
    let (status, library) = server
        .send(
            Method::POST,
            "/api/v1/libraries",
            Some(json!({ "name": name, "kind": kind, "folders": [dir.path()] })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{library}");
    let id = library["id"].as_i64().unwrap();
    server.state.scanner.wait_idle(id).await;
    (id, dir)
}

/// Gives the titles of `server` named `title` a TMDB id, as matching would.
pub(crate) async fn tmdb(server: &Server, title: &str, id: &str) {
    sqlx::query("UPDATE items SET external_ids = json_object('tmdb', ?) WHERE title = ? AND parent_id IS NULL")
        .bind(id)
        .bind(title)
        .execute(&server.state.db)
        .await
        .unwrap();
}

/// Den makes a link code for `libraries` with `limits`; Home links with it. Returns Home's link.
pub(crate) async fn link(den: &Server, home: &Server, libraries: Vec<i64>, limits: Value) -> Value {
    let mut body = json!({ "library_ids": libraries });
    body.as_object_mut()
        .unwrap()
        .extend(limits.as_object().unwrap().clone());
    let (status, code) = den
        .send(Method::POST, "/api/v1/server-links/codes", Some(body))
        .await;
    assert_eq!(status, StatusCode::CREATED, "{code}");
    let (status, link) = home
        .send(
            Method::POST,
            "/api/v1/linked-servers",
            Some(json!({ "link": code["link"] })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{link}");
    link
}

/// Puts the link's first library in `target` (a library id, "new", or null).
pub(crate) async fn place(home: &Server, link: &Value, target: Value) -> Value {
    let body = if target == "new" {
        json!({ "new": true })
    } else {
        json!({ "target_library_id": target })
    };
    let (status, link) = home
        .send(
            Method::PUT,
            &format!(
                "/api/v1/linked-servers/{}/libraries/{}",
                link["id"], link["libraries"][0]["id"]
            ),
            Some(body),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{link}");
    link
}

async fn titles(server: &Server, library: i64) -> Vec<Value> {
    let (_, page) = server
        .send(
            Method::GET,
            &format!("/api/v1/libraries/{library}/items"),
            None,
        )
        .await;
    page["items"].as_array().unwrap().clone()
}

fn find<'a>(titles: &'a [Value], title: &str) -> Option<&'a Value> {
    titles.iter().find(|t| t["title"] == title)
}

pub(crate) async fn sync(home: &Server, link: &Value) -> Value {
    let (status, link) = home
        .send(
            Method::POST,
            &format!("/api/v1/linked-servers/{}/sync", link["id"]),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{link}");
    link
}

#[tokio::test]
async fn a_linked_servers_titles_join_this_servers_libraries() {
    let den = Server::start("Den").await;
    let home = Server::start("Home").await;
    home.knows(&den).await;
    let (den_movies, den_dir) = library(
        &den,
        "Films",
        "movies",
        &[
            "Heat (1995)/Heat (1995).mp4",
            "Ronin (1998)/Ronin (1998).mp4",
        ],
        false,
    )
    .await;
    let (_private, _p) = library(
        &den,
        "Private",
        "movies",
        &["Secret (2001)/Secret (2001).mp4"],
        false,
    )
    .await;
    let (movies, _m) = library(
        &home,
        "Movies",
        "movies",
        &["Heat (1995)/Heat (1995).mp4"],
        false,
    )
    .await;
    tmdb(&den, "Heat", "949").await;
    tmdb(&home, "Heat", "949").await;
    tmdb(&den, "Ronin", "8195").await;
    // Den's artwork at its provider; a backdrop elsewhere (here, Home's own network) isn't taken.
    sqlx::query("UPDATE items SET poster_remote = 'https://image.tmdb.org/t/p/original/ronin.jpg', backdrop_remote = 'https://127.0.0.1:8730/api/v1/settings' WHERE title = 'Ronin'")
        .execute(&den.state.db)
        .await
        .unwrap();

    // A code over plain HTTP, or used twice, doesn't link.
    let (_, code) = den
        .send(
            Method::POST,
            "/api/v1/server-links/codes",
            Some(json!({ "library_ids": [den_movies] })),
        )
        .await;
    let raw = code["link"]
        .as_str()
        .unwrap()
        .rsplit('/')
        .next()
        .unwrap()
        .to_owned();
    let (status, _) = den
        .send(
            Method::POST,
            "/api/v1/federation/link",
            Some(json!({ "code": raw, "server_name": "Mallory", "link_version": 1 })),
        )
        .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = home
        .send(
            Method::POST,
            "/api/v1/linked-servers",
            Some(json!({ "link": code["link"] })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED);
    let (status, _) = home
        .send(
            Method::POST,
            "/api/v1/linked-servers",
            Some(json!({ "link": code["link"] })),
        )
        .await;
    assert_eq!(status, StatusCode::CONFLICT);

    // Den has one account for the whole Home server, with only the shared library.
    let (_, links) = den.send(Method::GET, "/api/v1/server-links", None).await;
    assert_eq!(links.as_array().unwrap().len(), 1, "{links}");
    assert_eq!(links[0]["name"], "Home");
    assert_eq!(links[0]["library_ids"], json!([den_movies]));
    // Home keeps the token sealed: what's stored can't be used.
    let stored: String = sqlx::query_scalar("SELECT token FROM links")
        .fetch_one(&home.state.db)
        .await
        .unwrap();
    assert_eq!(
        common::me_status(&den.app, &stored).await,
        StatusCode::UNAUTHORIZED
    );

    // The shared library comes not shown.
    let (_, list) = home.send(Method::GET, "/api/v1/linked-servers", None).await;
    let link = list[0].clone();
    assert_eq!(link["status"], "active", "{link}");
    assert_eq!(link["libraries"][0]["name"], "Films");
    assert_eq!(link["libraries"][0]["target_library_id"], Value::Null);
    assert!(find(&titles(&home, movies).await, "Ronin").is_none());

    // Films into Movies: Heat once with two sources (Den's second), Ronin from Den.
    let placed = place(&home, &link, json!(movies)).await;
    assert_eq!(placed["libraries"][0]["titles"], 2, "{placed}");
    let list = titles(&home, movies).await;
    assert_eq!(list.iter().filter(|t| t["title"] == "Heat").count(), 1);
    let heat = find(&list, "Heat").unwrap()["id"].clone();
    let ronin = find(&list, "Ronin").expect("Ronin from Den")["id"].clone();
    let (_, detail) = home
        .send(Method::GET, &format!("/api/v1/items/{heat}"), None)
        .await;
    let files = detail["files"].as_array().unwrap();
    assert_eq!(files.len(), 2, "{detail}");
    assert_eq!(files[0]["server"], Value::Null);
    assert_eq!(files[1]["server"], "Den");
    assert!(files[1]["id"].as_i64().unwrap() < 0);
    let (_, detail) = home
        .send(Method::GET, &format!("/api/v1/items/{ronin}"), None)
        .await;
    assert_eq!(detail["files"][0]["server"], "Den", "{detail}");
    // Here only through Den: its info and poster come from Den, with no match here. Its
    // backdrop elsewhere doesn't count as one, and no provider URL is taken.
    assert!(detail["poster_url"].as_str().is_some(), "{detail}");
    assert_eq!(detail["metadata_status"], "linked", "{detail}");
    let (poster, backdrop, link_poster, link_backdrop): (
        Option<String>,
        Option<String>,
        bool,
        bool,
    ) = sqlx::query_as(
        "SELECT poster_remote, backdrop_remote, link_poster, link_backdrop FROM items WHERE id = ?",
    )
    .bind(ronin.as_i64().unwrap())
    .fetch_one(&home.state.db)
    .await
    .unwrap();
    assert_eq!((poster, backdrop), (None, None));
    assert!(link_poster);
    assert!(link_backdrop, "Den has a backdrop URL, served by Den");

    // A new library, then back: Ronin moves, the same title (its watch state with it).
    let placed = place(&home, &link, json!("new")).await;
    let made = placed["libraries"][0]["target_library_id"]
        .as_i64()
        .unwrap();
    let (_, made_library) = home
        .send(Method::GET, &format!("/api/v1/libraries/{made}"), None)
        .await;
    assert_eq!(made_library["name"], "Films · Den");
    assert_eq!(
        find(&titles(&home, made).await, "Ronin").unwrap()["id"],
        ronin
    );
    assert!(find(&titles(&home, movies).await, "Ronin").is_none());
    place(&home, &link, json!(movies)).await;
    assert_eq!(
        find(&titles(&home, movies).await, "Ronin").unwrap()["id"],
        ronin
    );

    // Not shown: Ronin leaves, Heat keeps only its own file.
    place(&home, &link, Value::Null).await;
    assert!(find(&titles(&home, movies).await, "Ronin").is_none());
    let (_, detail) = home
        .send(Method::GET, &format!("/api/v1/items/{heat}"), None)
        .await;
    assert_eq!(detail["files"].as_array().unwrap().len(), 1);
    place(&home, &link, json!(movies)).await;

    // Deleted on Den: gone from Home at the next check.
    std::fs::remove_dir_all(den_dir.path().join("Ronin (1998)")).unwrap();
    den.send(
        Method::POST,
        &format!("/api/v1/libraries/{den_movies}/scan"),
        None,
    )
    .await;
    den.state.scanner.wait_idle(den_movies).await;
    sync(&home, &link).await;
    assert!(find(&titles(&home, movies).await, "Ronin").is_none());
    assert!(find(&titles(&home, movies).await, "Heat").is_some());

    // Den ends the link: Home marks it removed, and keeps only its own.
    let account = links[0]["id"].as_i64().unwrap();
    let (status, _) = den
        .send(
            Method::DELETE,
            &format!("/api/v1/server-links/{account}"),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let link = sync(&home, &link).await;
    assert_eq!(link["status"], "removed", "{link}");
    let (_, detail) = home
        .send(Method::GET, &format!("/api/v1/items/{heat}"), None)
        .await;
    assert_eq!(detail["files"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn a_linked_title_plays_from_its_server_within_its_limits() {
    let den = Server::start("Den").await;
    let home = Server::start("Home").await;
    home.knows(&den).await;
    let (den_movies, _d) = library(
        &den,
        "Films",
        "movies",
        &["Ronin (1998)/Ronin (1998).mp4"],
        true,
    )
    .await;
    // Without ffmpeg the file is a stand-in, too small to play: skipped.
    if sqlx::query_scalar::<_, i64>("SELECT size FROM media_files")
        .fetch_one(&den.state.db)
        .await
        .unwrap()
        < 1000
    {
        return;
    }
    let (movies, _m) = library(&home, "Movies", "movies", &[], false).await;
    let link = link(&den, &home, vec![den_movies], json!({ "max_streams": 1 })).await;
    place(&home, &link, json!(movies)).await;
    let ronin = find(&titles(&home, movies).await, "Ronin").unwrap()["id"]
        .as_i64()
        .unwrap();
    let (_, detail) = home
        .send(Method::GET, &format!("/api/v1/items/{ronin}"), None)
        .await;
    let source = detail["files"][0]["id"].as_i64().unwrap();
    assert!(source < 0, "{detail}");

    let (sam, sam_token) = common::create_user(&home.app, &home.token, "sam", "user").await;
    let (rita, rita_token) = common::create_user(&home.app, &home.token, "rita", "user").await;
    let (_kid, kid_token) = common::create_user(&home.app, &home.token, "kid", "user").await;
    for user in [sam, rita, _kid] {
        home.send(
            Method::PUT,
            &format!("/api/v1/users/{user}/libraries"),
            Some(json!({ "library_ids": [movies] })),
        )
        .await;
    }
    let play = |token: String| {
        let app = home.app.clone();
        async move {
            let response = common::call(
                &app,
                Method::POST,
                &format!("/api/v1/files/{source}/playback"),
                Some(&token),
                Some(json!({ "capabilities": crate::transcode::chrome() })),
            )
            .await;
            let status = response.status();
            (status, common::json(response).await)
        }
    };

    // Sam's play opens on Den, and streams through Home (Den has no address of its own).
    let (status, session) = play(sam_token.clone()).await;
    assert_eq!(status, StatusCode::OK, "{session}");
    let url = session["url"].as_str().unwrap();
    assert!(
        url.starts_with(&format!(
            "/api/v1/linked-servers/{}/relay/api/v1/playback/",
            link["id"]
        )),
        "{url}"
    );
    let response = common::call(&home.app, Method::GET, url, None, None).await;
    assert!(response.status().is_success(), "{}", response.status());
    assert!(!common::text_bytes(response).await.is_empty());

    // His progress stays on Home; Den only knows its link played Ronin.
    let response = common::call(
        &home.app,
        Method::PUT,
        &format!("/api/v1/items/{ronin}/progress"),
        Some(&sam_token),
        Some(json!({ "position": 60.0, "duration": 2.0 })),
    )
    .await;
    assert!(response.status().is_success());
    let den_states: i64 = sqlx::query_scalar("SELECT count(*) FROM user_item_state")
        .fetch_one(&den.state.db)
        .await
        .unwrap();
    assert_eq!(den_states, 0);
    let (_, links) = den.send(Method::GET, "/api/v1/server-links", None).await;
    assert_eq!(links[0]["streams"], 1, "{links}");
    assert_eq!(links[0]["recent"][0]["title"], "Ronin");

    // One stream allowed: Sam playing again replaces his own, Rita is refused until he stops.
    let (status, again) = play(sam_token.clone()).await;
    assert_eq!(status, StatusCode::OK, "{again}");
    let (status, busy) = play(rita_token.clone()).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS, "{busy}");
    assert!(
        busy["detail"].as_str().unwrap().starts_with("Den is busy"),
        "{busy}"
    );
    let stop = format!("/api/v1/playback/{}", again["session_id"].as_str().unwrap());
    assert_eq!(
        common::call(&home.app, Method::DELETE, &stop, None, None)
            .await
            .status(),
        StatusCode::NO_CONTENT
    );
    // The stop reaches Den in the background.
    let mut status = StatusCode::TOO_MANY_REQUESTS;
    for _ in 0..50 {
        let (s, session) = play(rita_token.clone()).await;
        status = s;
        if s == StatusCode::OK {
            let stop = format!(
                "/api/v1/playback/{}",
                session["session_id"].as_str().unwrap()
            );
            common::call(&home.app, Method::DELETE, &stop, None, None).await;
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    assert_eq!(status, StatusCode::OK);

    // A child's age limit applies to linked titles as to the server's own.
    sqlx::query("UPDATE items SET min_age = 18 WHERE id = ?")
        .bind(ronin)
        .execute(&home.state.db)
        .await
        .unwrap();
    sqlx::query("UPDATE users SET max_age = 12 WHERE username = 'kid'")
        .execute(&home.state.db)
        .await
        .unwrap();
    assert_eq!(play(kid_token).await.0, StatusCode::NOT_FOUND);

    // With Den's own address, streams come straight from there.
    for _ in 0..50 {
        if den.state.transcoder.active().is_empty() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    let (status, _) = den
        .send(
            Method::PUT,
            "/api/v1/server-links/address",
            Some(json!({ "address": "https://den.example.com" })),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    sync(&home, &link).await;
    let (status, session) = play(sam_token).await;
    assert_eq!(status, StatusCode::OK, "{session}");
    assert!(
        session["url"]
            .as_str()
            .unwrap()
            .starts_with("https://den.example.com/api/v1/playback/"),
        "{session}"
    );
}

#[tokio::test]
async fn links_refuse_what_they_must() {
    let den = Server::start("Den").await;
    let home = Server::start("Home").await;
    home.knows(&den).await;
    let (den_movies, _d) = library(
        &den,
        "Films",
        "movies",
        &["Heat (1995)/Heat (1995).mp4"],
        false,
    )
    .await;

    // Only admins make codes; only a linked server's account reads what's shared.
    let (_, token) = common::create_user(&den.app, &den.token, "rita", "user").await;
    let response = common::call(
        &den.app,
        Method::POST,
        "/api/v1/server-links/codes",
        Some(&token),
        Some(json!({ "library_ids": [den_movies] })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    for uri in [
        "/api/v1/federation/shared",
        &format!("/api/v1/federation/catalog?library={den_movies}"),
    ] {
        assert_eq!(
            common::call(&den.app, Method::GET, uri, Some(&token), None)
                .await
                .status(),
            StatusCode::FORBIDDEN
        );
    }

    // Another link version is refused, naming the server to update.
    let (_, code) = den
        .send(
            Method::POST,
            "/api/v1/server-links/codes",
            Some(json!({ "library_ids": [den_movies] })),
        )
        .await;
    let raw = code["link"]
        .as_str()
        .unwrap()
        .rsplit('/')
        .next()
        .unwrap()
        .to_owned();
    let body =
        serde_json::to_vec(&json!({ "code": raw, "server_name": "Home", "link_version": 0 }))
            .unwrap();
    match lithium_server::linked::send(
        &home.state,
        &den.state.identity.public_key,
        Method::POST,
        "/api/v1/federation/link",
        None,
        Some(body),
    )
    .await
    {
        Err(lithium_server::linked::CallError::Refused(status, detail)) => {
            assert_eq!(status, StatusCode::UPGRADE_REQUIRED);
            assert_eq!(detail, "Home needs to update Lithium to link these servers");
        }
        other => panic!("{other:?}"),
    }

    // Unlinked from Home: Den's account for it goes too.
    let (status, link) = home
        .send(
            Method::POST,
            "/api/v1/linked-servers",
            Some(json!({ "link": code["link"] })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{link}");
    let (status, _) = home
        .send(
            Method::DELETE,
            &format!("/api/v1/linked-servers/{}", link["id"]),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (_, links) = den.send(Method::GET, "/api/v1/server-links", None).await;
    assert_eq!(links, json!([]));
}

#[tokio::test]
async fn a_linked_title_takes_its_info_and_artwork_from_its_server() {
    let den = Server::start("Den").await;
    let home = Server::start("Home").await;
    home.knows(&den).await;
    let (den_movies, den_dir) = library(
        &den,
        "Films",
        "movies",
        &["Ronin (1998)/Ronin (1998).mp4"],
        false,
    )
    .await;
    let (movies, _m) = library(&home, "Movies", "movies", &[], false).await;
    // Den matched Ronin; its poster is its owner's own file, which no provider has.
    let poster = den_dir.path().join("Ronin (1998)/poster.png");
    image::RgbImage::from_pixel(20, 30, image::Rgb([200, 40, 40]))
        .save(&poster)
        .unwrap();
    sqlx::query(
        "UPDATE items SET external_ids = json_object('tmdb', '8195'), provider_id = 'tmdb:8195',
            metadata_status = 'matched', metadata_updated_at = '2026-01-01T00:00:00Z',
            overview = 'A heist.', genres = '[\"Action\",\"Thriller\"]', runtime = 122,
            studios = '[\"United Artists\"]', local_poster = ?
         WHERE title = 'Ronin'",
    )
    .bind(poster.to_string_lossy())
    .execute(&den.state.db)
    .await
    .unwrap();

    let link = link(&den, &home, vec![den_movies], json!({})).await;
    place(&home, &link, json!(movies)).await;
    let ronin = find(&titles(&home, movies).await, "Ronin").unwrap()["id"].clone();
    let item = |id: &Value| format!("/api/v1/items/{id}");
    let (_, detail) = home.send(Method::GET, &item(&ronin), None).await;
    // Home has no TMDB key: everything comes from Den, and nothing waits for a match.
    assert_eq!(detail["metadata_status"], "linked", "{detail}");
    assert_eq!(detail["overview"], "A heist.");
    assert_eq!(detail["genres"], json!(["Action", "Thriller"]));
    assert_eq!(detail["studios"], json!(["United Artists"]));
    assert_eq!(detail["runtime"], 122);
    assert_eq!(detail["external_ids"]["tmdb"], "8195");
    assert_eq!(detail["backdrop_url"], Value::Null, "Den has no backdrop");

    // Its poster, from Den over the link, then stored here.
    let url = detail["poster_url"].as_str().expect("a poster").to_owned();
    let response = common::call(&home.app, Method::GET, &url, Some(&home.token), None).await;
    assert_eq!(response.status(), StatusCode::OK);
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    let shown = image::load_from_memory(&bytes).unwrap().to_rgb8();
    let red = shown.get_pixel(10, 15);
    assert!(red[0] > 150 && red[1] < 100, "Den's poster: {red:?}");
    let stored: Option<String> = sqlx::query_scalar("SELECT poster FROM items WHERE id = ?")
        .bind(ronin.as_i64().unwrap())
        .fetch_one(&home.state.db)
        .await
        .unwrap();
    assert!(stored.is_some(), "stored here");

    // Renamed on Den, its summary locked here: the next copy brings the title, not the summary.
    sqlx::query("UPDATE items SET locked = '[\"overview\"]', overview = 'Mine.' WHERE id = ?")
        .bind(ronin.as_i64().unwrap())
        .execute(&home.state.db)
        .await
        .unwrap();
    sqlx::query(
        "UPDATE items SET title = 'Ronin (Director''s Cut)', overview = 'A longer heist.',
            metadata_updated_at = '2026-02-01T00:00:00Z' WHERE title = 'Ronin'",
    )
    .execute(&den.state.db)
    .await
    .unwrap();
    sync(&home, &link).await;
    let list = titles(&home, movies).await;
    assert_eq!(list.len(), 1, "the same title, renamed: {list:?}");
    assert_eq!(list[0]["id"], ronin);
    assert_eq!(list[0]["title"], "Ronin (Director's Cut)");
    let (_, detail) = home.send(Method::GET, &item(&ronin), None).await;
    assert_eq!(detail["overview"], "Mine.");

    // A refresh here leaves it alone.
    let (status, _) = home
        .send(
            Method::POST,
            &format!("/api/v1/items/{ronin}/metadata/refresh?mode=replace"),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let (_, detail) = home.send(Method::GET, &item(&ronin), None).await;
    assert_eq!(detail["metadata_status"], "linked");
}

/// Matches every movie of `server`, with a poster of its owner's own (in `dir`).
async fn posters(server: &Server, dir: &TempDir) {
    let poster = dir.path().join("poster.png");
    image::RgbImage::from_pixel(20, 30, image::Rgb([200, 40, 40]))
        .save(&poster)
        .unwrap();
    sqlx::query(
            "UPDATE items SET local_poster = ?1, external_ids = json_object('tmdb', id || ''), provider_id = 'tmdb:' || id,
                metadata_status = 'matched', metadata_updated_at = '2026-01-01T00:00:00Z', overview = 'From Den.' WHERE kind = 'movie'",
    )
    .bind(poster.to_string_lossy())
    .execute(&server.state.db)
    .await
    .unwrap();
}

/// How many posters `server` has stored.
async fn stored(server: &Server) -> i64 {
    sqlx::query_scalar("SELECT count(*) FROM items WHERE poster IS NOT NULL")
        .fetch_one(&server.state.db)
        .await
        .unwrap()
}

/// Waits for `server`'s copy to end; returns how each run ended, the last first.
async fn ended(server: &Server) -> Vec<String> {
    for _ in 0..600 {
        let list = server.state.jobs.list();
        if !list.jobs.iter().any(|j| j.id.starts_with("linked:")) {
            return list
                .finished
                .into_iter()
                .filter(|j| j.id.starts_with("linked:"))
                .map(|j| j.outcome)
                .collect();
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    panic!("the copy never ends");
}

#[tokio::test]
async fn linked_posters_come_by_themselves_with_their_progress() {
    let den = Server::start("Den").await;
    let home = Server::start("Home").await;
    home.knows(&den).await;
    let names: Vec<String> = (1..=30)
        .map(|n| format!("Film {n} (2001)/Film {n} (2001).mp4"))
        .collect();
    let names: Vec<&str> = names.iter().map(String::as_str).collect();
    let (den_movies, den_dir) = library(&den, "Films", "movies", &names, false).await;
    posters(&den, &den_dir).await;
    let (movies, _m) = library(&home, "Movies", "movies", &[], false).await;
    let shown = link(&den, &home, vec![den_movies], json!({})).await;
    assert!(ended(&home).await.is_empty(), "nothing placed, no job");
    let job = format!("linked:{}", shown["id"]);

    // Held while it runs: the job and the library both tell what's left, and from where.
    let mut events = home.state.events.subscribe();
    place(&home, &shown, json!(movies)).await;
    assert!(home.state.jobs.pause(&job, true), "running");
    let stats = || async {
        let (_, list) = home.send(Method::GET, "/api/v1/libraries", None).await;
        list[0]["stats"].clone()
    };
    tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    let held = stored(&home).await;
    assert!(held < 30, "paused before the end: {held}");
    let list = home.state.jobs.list();
    assert_eq!(list.jobs[0].name, "Copying from Den");
    assert_eq!(list.jobs[0].left, 30 - held);
    let now = stats().await;
    assert_eq!(now["linked_fetching"], 30 - held, "{now}");
    assert_eq!(now["linked_from"], "Den");
    assert_eq!(now["metadata_waiting_key"], 0);

    // Den goes away: the run ends with posters left. Back, the next check brings them.
    let remote = |on: bool| {
        den.send(
            Method::PUT,
            "/api/v1/settings/remote",
            Some(json!({ "enabled": on })),
        )
    };
    remote(false).await;
    home.state.jobs.pause(&job, false);
    assert_eq!(ended(&home).await, ["incomplete"]);
    assert!(stored(&home).await < 30);
    assert_eq!(stats().await["linked_fetching"], 0, "no run, no progress");
    remote(true).await;
    home.knows(&den).await;
    let id = shown["id"].as_i64().unwrap();
    // The first check may still find the connection it had: the next one dials again.
    for _ in 0..5 {
        lithium_server::linked::sync(&home.state, id, false)
            .await
            .unwrap();
        if ended(&home).await[0] == "done" {
            break;
        }
    }
    assert_eq!(ended(&home).await[0], "done");
    assert_eq!(stored(&home).await, 30, "with no page asking");

    // What the apps follow: the count down to 0, and the library's news.
    let (mut counts, mut updated) = (Vec::new(), 0);
    while let Ok(message) = events.try_recv() {
        let event: Value = serde_json::from_str(&message).unwrap();
        match event["type"].as_str() {
            Some("linked.progress") => {
                assert_eq!(event["data"]["library_id"], movies);
                assert_eq!(event["data"]["server"], "Den");
                counts.push(event["data"]["remaining"].as_i64().unwrap());
            }
            Some("metadata.updated") => updated += 1,
            _ => {}
        }
    }
    assert_eq!(counts.first(), Some(&30));
    assert_eq!(counts.last(), Some(&0));
    assert!(updated >= 2, "once the info is in, once the posters are");

    // The minute's check with nothing new: no job.
    let runs = ended(&home).await.len();
    lithium_server::linked::sync(&home.state, id, false)
        .await
        .unwrap();
    assert_eq!(ended(&home).await.len(), runs);

    // Cancelled: it stops, what's stored stays.
    sqlx::query("UPDATE items SET poster = NULL")
        .execute(&home.state.db)
        .await
        .unwrap();
    sync(&home, &shown).await;
    assert!(home.state.jobs.cancel(&job));
    assert_eq!(ended(&home).await[0], "cancelled");
    assert!(stored(&home).await < 30);
}

#[tokio::test]
async fn a_movie_on_both_servers_takes_the_linked_info_until_there_is_a_key() {
    let den = Server::start("Den").await;
    let home = Server::start("Home").await;
    home.knows(&den).await;
    let heat = ["Heat (1995)/Heat (1995).mp4"];
    let (den_movies, den_dir) = library(&den, "Films", "movies", &heat, false).await;
    posters(&den, &den_dir).await;
    let (movies, _m) = library(&home, "Movies", "movies", &heat, false).await;
    let link = link(&den, &home, vec![den_movies], json!({})).await;
    place(&home, &link, json!(movies)).await;
    assert_eq!(ended(&home).await[0], "done");

    let list = titles(&home, movies).await;
    assert_eq!(list.len(), 1, "{list:?}");
    let path = format!("/api/v1/items/{}", list[0]["id"]);
    let detail = || async { home.send(Method::GET, &path, None).await.1 };
    let shown = detail().await;
    assert_eq!(shown["metadata_status"], "linked", "{shown}");
    assert_eq!(shown["overview"], "From Den.");
    assert_eq!(shown["files"].as_array().unwrap().len(), 2);
    assert_eq!(stored(&home).await, 1);
    // Its own file is still found where it was.
    home.send(
        Method::POST,
        &format!("/api/v1/libraries/{movies}/scan"),
        None,
    )
    .await;
    home.state.scanner.wait_idle(movies).await;
    assert_eq!(titles(&home, movies).await.len(), 1);

    // A key: matched here from now on, and a new copy leaves it alone.
    lithium_server::linked::release(&home.state, None)
        .await
        .unwrap();
    sqlx::query("INSERT INTO settings (key, value) VALUES ('tmdb_api_key', 'k')")
        .execute(&home.state.db)
        .await
        .unwrap();
    sync(&home, &link).await;
    ended(&home).await;
    assert_ne!(detail().await["metadata_status"], "linked");

    // Without one it takes Den's again, until the link goes: then it waits for a key here.
    sqlx::query("DELETE FROM settings WHERE key = 'tmdb_api_key'")
        .execute(&home.state.db)
        .await
        .unwrap();
    sync(&home, &link).await;
    ended(&home).await;
    assert_eq!(detail().await["metadata_status"], "linked");
    let (status, _) = home
        .send(
            Method::DELETE,
            &format!("/api/v1/linked-servers/{}", link["id"]),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let left = detail().await;
    assert_eq!(left["metadata_status"], "pending", "{left}");
    assert_eq!(left["files"].as_array().unwrap().len(), 1);
}

/// Den and Home, each able to dial the other.
pub(crate) async fn pair() -> (Server, Server) {
    let den = Server::start("Den").await;
    let home = Server::start("Home").await;
    home.knows(&den).await;
    den.knows(&home).await;
    (den, home)
}

/// Home links with a code of Den's for `theirs`, and shows it `ours` in return.
async fn link_both(den: &Server, home: &Server, theirs: i64, ours: Value) -> Value {
    let (_, code) = den
        .send(
            Method::POST,
            "/api/v1/server-links/codes",
            Some(json!({ "library_ids": [theirs] })),
        )
        .await;
    let mut body = json!({ "link": code["link"] });
    body.as_object_mut()
        .unwrap()
        .extend(ours.as_object().unwrap().clone());
    let (status, link) = home
        .send(Method::POST, "/api/v1/linked-servers", Some(body))
        .await;
    assert_eq!(status, StatusCode::CREATED, "{link}");
    link
}

pub(crate) async fn list(server: &Server, path: &str) -> Value {
    server.send(Method::GET, path, None).await.1
}

/// `server`'s only link once its copy has run (it starts by itself), with `libraries` of them.
async fn its_link(server: &Server, libraries: usize) -> Value {
    let mut links = Value::Null;
    for _ in 0..200 {
        links = list(server, "/api/v1/linked-servers").await;
        if links[0]["libraries"]
            .as_array()
            .is_some_and(|l| l.len() == libraries)
        {
            return links[0].clone();
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    panic!("no link with {libraries} libraries: {links}");
}

fn warned(warnings: &Value) -> Option<&Value> {
    warnings
        .as_array()
        .unwrap()
        .iter()
        .find(|w| w["kind"] == "linked_libraries")
}

#[tokio::test]
async fn a_link_goes_both_ways_and_ends_both_ways() {
    let (den, home) = pair().await;
    let (films, _d) = library(
        &den,
        "Films",
        "movies",
        &["Heat (1995)/Heat (1995).mp4"],
        false,
    )
    .await;
    let (den_shows, _s) = library(&den, "Den's movies", "movies", &[], false).await;
    let (movies, _m) = library(
        &home,
        "Movies",
        "movies",
        &["Ronin (1998)/Ronin (1998).mp4"],
        false,
    )
    .await;
    let (private, _p) = library(&home, "Private", "movies", &[], false).await;

    // A library that can't be shared is refused before the code is used up.
    let link = link_both(
        &den,
        &home,
        films,
        json!({ "library_ids": [movies], "max_streams": 1, "max_bitrate": 4_000_000 }),
    )
    .await;
    assert_eq!(link["two_way"], true);

    // Each lists the other once, with what it shares.
    let given = list(&home, "/api/v1/server-links").await;
    assert_eq!(given.as_array().unwrap().len(), 1, "{given}");
    assert_eq!(given[0]["name"], "Den");
    assert_eq!(given[0]["server_key"], link["server_key"]);
    assert_eq!(given[0]["library_ids"], json!([movies]));
    assert_eq!(given[0]["max_streams"], 1);
    assert_eq!(given[0]["max_bitrate"], 4_000_000);
    let back = its_link(&den, 1).await;
    assert_eq!(back["server_name"], "Home");
    assert_eq!(back["two_way"], true);
    assert_eq!(back["libraries"][0]["name"], "Movies");
    assert_eq!(back["libraries"][0]["target_library_id"], Value::Null);

    // Den's admins are told, until it has a place.
    let warnings = list(&den, "/api/v1/server/warnings").await;
    let told = warned(&warnings).expect("a reminder");
    assert_eq!(
        told["text"],
        "Home shares a library that doesn’t show here yet."
    );
    assert_eq!(told["path"], "/settings/linked");
    place(&den, &back, json!(den_shows)).await;
    assert!(warned(&list(&den, "/api/v1/server/warnings").await).is_none());
    place(&home, &link, json!(movies)).await;
    ended(&den).await;
    ended(&home).await;
    assert!(find(&titles(&den, den_shows).await, "Ronin").is_some());
    assert!(find(&titles(&home, movies).await, "Heat").is_some());

    // A title shown through the link is never shared back.
    let back = sync(&den, &back).await;
    assert_eq!(back["libraries"][0]["titles"], 1);
    assert_eq!(titles(&den, den_shows).await.len(), 1);

    // Home shares another library, then none: the link stays.
    let account = format!("/api/v1/server-links/{}", given[0]["id"]);
    for (ids, count) in [(json!([movies, private]), 2), (json!([]), 0)] {
        let (status, _) = home
            .send(Method::PUT, &account, Some(json!({ "library_ids": ids })))
            .await;
        assert_eq!(status, StatusCode::OK);
        let now = sync(&den, &back).await;
        assert_eq!(now["libraries"].as_array().unwrap().len(), count, "{now}");
        assert_eq!(now["status"], "active");
    }
    assert_eq!(titles(&den, den_shows).await.len(), 0);

    // Home stops it from its sharing side: gone here, and over there both ways too.
    let (status, _) = home.send(Method::DELETE, &account, None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    for path in ["/api/v1/linked-servers", "/api/v1/server-links"] {
        assert_eq!(list(&home, path).await, json!([]), "{path}");
    }
    assert!(find(&titles(&home, movies).await, "Heat").is_none());
    assert_eq!(list(&den, "/api/v1/server-links").await, json!([]));
    assert_eq!(
        list(&den, "/api/v1/linked-servers").await[0]["status"],
        "removed"
    );
}

#[tokio::test]
async fn a_one_way_link_goes_both_ways_by_itself_and_shares_nothing() {
    let (den, home) = pair().await;
    let (films, _d) = library(&den, "Films", "movies", &[], false).await;
    let (_movies, _m) = library(&home, "Movies", "movies", &[], false).await;
    let link = link_both(&den, &home, films, json!({})).await;
    its_link(&den, 0).await;

    // As links were before.
    for (server, sql) in [
        (&den, "DELETE FROM links"),
        (
            &home,
            "DELETE FROM users WHERE id IN (SELECT user_id FROM server_links)",
        ),
        (&home, "UPDATE links SET returned = 0"),
    ] {
        sqlx::query(sql).execute(&server.state.db).await.unwrap();
    }
    assert_eq!(
        list(&home, "/api/v1/linked-servers").await[0]["two_way"],
        false
    );
    let link = sync(&home, &link).await;
    assert_eq!(link["two_way"], true);
    let back = its_link(&den, 0).await;
    assert_eq!(back["server_name"], "Home");
    let given = list(&home, "/api/v1/server-links").await;
    assert_eq!(given[0]["library_ids"], json!([]));
    assert_eq!(sync(&den, &back).await["status"], "active");

    // Den ends it from its linking side; Home learns at once.
    let (status, _) = den
        .send(
            Method::DELETE,
            &format!("/api/v1/linked-servers/{}", back["id"]),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(list(&den, "/api/v1/server-links").await, json!([]));
    assert_eq!(list(&home, "/api/v1/server-links").await, json!([]));
    assert_eq!(
        list(&home, "/api/v1/linked-servers").await[0]["status"],
        "removed"
    );
}

#[tokio::test]
async fn the_way_back_is_taken_only_from_the_linked_server() {
    let (den, home) = pair().await;
    let other = Server::start("Other").await;
    other.knows(&den).await;
    let (films, _d) = library(&den, "Films", "movies", &[], false).await;
    let link = link_both(&den, &home, films, json!({})).await;
    let token = lithium_server::linked::link(&home.state, link["id"].as_i64().unwrap())
        .await
        .unwrap()
        .unwrap()
        .token;
    let body = json!({ "token": "x" });
    let path = "/api/v1/federation/back";

    // Over plain HTTP, and from a person's account.
    for token in [&token, &den.token] {
        let response = common::call(
            &den.app,
            Method::POST,
            path,
            Some(token),
            Some(body.clone()),
        )
        .await;
        assert_eq!(response.status(), StatusCode::FORBIDDEN);
    }
    // From another server that got hold of the token.
    match lithium_server::linked::send(
        &other.state,
        &den.state.identity.public_key,
        Method::POST,
        path,
        Some(&token),
        Some(body.to_string().into_bytes()),
    )
    .await
    {
        Err(lithium_server::linked::CallError::Refused(status, _)) => {
            assert_eq!(status, StatusCode::FORBIDDEN);
        }
        other => panic!("{other:?}"),
    }

    // A library that can't be shared is refused before the code is used up.
    let (_, code) = den
        .send(
            Method::POST,
            "/api/v1/server-links/codes",
            Some(json!({ "library_ids": [films] })),
        )
        .await;
    for (ids, expected) in [
        (json!([999]), StatusCode::BAD_REQUEST),
        (json!([]), StatusCode::CREATED),
    ] {
        let (status, answer) = home
            .send(
                Method::POST,
                "/api/v1/linked-servers",
                Some(json!({ "link": code["link"], "library_ids": ids })),
            )
            .await;
        assert_eq!(status, expected, "{answer}");
    }
}

#[tokio::test]
async fn two_servers_without_a_key_never_copy_each_other_without_end() {
    let (den, home) = pair().await;
    let heat = ["Heat (1995)/Heat (1995).mp4"];
    let (films, _d) = library(&den, "Films", "movies", &heat, false).await;
    let (movies, _m) = library(&home, "Movies", "movies", &heat, false).await;
    let link = link_both(&den, &home, films, json!({ "library_ids": [movies] })).await;
    let back = its_link(&den, 1).await;
    // The same film by its id, matched by neither.
    tmdb(&den, "Heat", "949").await;
    tmdb(&home, "Heat", "949").await;
    place(&home, &link, json!(movies)).await;
    place(&den, &back, json!(films)).await;

    let state = |server: &Server| {
        let db = server.state.db.clone();
        async move {
            sqlx::query_as::<_, (String, Option<String>, Option<i64>)>(
                "SELECT metadata_status, metadata_updated_at, link_id FROM items WHERE kind = 'movie'",
            )
            .fetch_one(&db)
            .await
            .unwrap()
        }
    };
    let (first_home, first_den) = (state(&home).await, state(&den).await);
    assert_eq!((first_home.2, first_den.2), (None, None));
    for _ in 0..2 {
        sync(&home, &link).await;
        sync(&den, &back).await;
    }
    assert_eq!(state(&home).await, first_home);
    assert_eq!(state(&den).await, first_den);

    // Pointing at each other, as before this rule: asking for the poster ends, and the next copy
    // gives each its film back.
    for server in [&home, &den] {
        sqlx::query(
            "UPDATE items SET metadata_status = 'linked', link_poster = 1, link_id = (SELECT id FROM links),
                link_remote_id = (SELECT i.id FROM items i WHERE i.kind = 'movie') WHERE kind = 'movie'",
        )
        .execute(&server.state.db)
        .await
        .unwrap();
    }
    let id = titles(&home, movies).await[0]["id"].clone();
    let asked = tokio::time::timeout(
        std::time::Duration::from_secs(20),
        home.send(
            Method::GET,
            &format!("/api/v1/items/{id}/images/poster"),
            None,
        ),
    )
    .await
    .expect("the two ask each other without end");
    assert_eq!(asked.0, StatusCode::NOT_FOUND);
    sync(&home, &link).await;
    sync(&den, &back).await;
    assert_eq!(state(&home).await.0, "pending");
    assert_eq!(state(&den).await.0, "pending");
}

/// Writes a 3-second FLAC song of `artist` / `album` under `dir`; false without ffmpeg.
pub(crate) fn song(
    dir: &std::path::Path,
    (artist, album): (&str, &str),
    number: u32,
    title: &str,
) -> bool {
    let path = dir.join(format!("{artist}/{album}/{number:02} - {title}.flac"));
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::process::Command::new("ffmpeg")
        .args(["-v", "error", "-y", "-f", "lavfi", "-i"])
        .arg("sine=frequency=440:duration=3")
        .args(["-metadata", &format!("artist={artist}")])
        .args(["-metadata", &format!("album={album}")])
        .args(["-metadata", &format!("title={title}")])
        .args(["-metadata", &format!("track={number}")])
        .arg(path)
        .status()
        .is_ok_and(|s| s.success())
}

pub(crate) async fn scan(server: &Server, library: i64) {
    let path = format!("/api/v1/libraries/{library}/scan");
    server.send(Method::POST, &path, None).await;
    server.state.scanner.wait_idle(library).await;
}

/// The ids of `server`'s items of `kind` titled `title`, in `library`.
pub(crate) async fn ids(server: &Server, library: i64, kind: &str, title: &str) -> Vec<i64> {
    sqlx::query_scalar(
        "SELECT id FROM items WHERE library_id = ? AND kind = ? AND title = ? ORDER BY id",
    )
    .bind(library)
    .bind(kind)
    .bind(title)
    .fetch_all(&server.state.db)
    .await
    .unwrap()
}

/// Den's music (Bea: Early with One, Two and Three; Dee: Solo with Alone) and Home's own (Bea:
/// Early with One and Two). `None` without ffmpeg.
pub(crate) async fn music(den: &Server, home: &Server) -> Option<((i64, TempDir), (i64, TempDir))> {
    let theirs = tempfile::tempdir().unwrap();
    let early = ("Bea", "Early");
    if !(song(theirs.path(), early, 1, "One")
        && song(theirs.path(), early, 2, "Two")
        && song(theirs.path(), early, 3, "Three")
        && song(theirs.path(), ("Dee", "Solo"), 1, "Alone"))
    {
        eprintln!("ffmpeg missing: skipped");
        return None;
    }
    std::fs::write(
        theirs.path().join("Dee/Solo/01 - Alone.lrc"),
        "[00:01.00]All alone",
    )
    .unwrap();
    let ours = tempfile::tempdir().unwrap();
    song(ours.path(), early, 1, "One");
    song(ours.path(), early, 2, "Two");
    let mut made = Vec::new();
    for (server, dir) in [(den, theirs), (home, ours)] {
        let body = json!({ "name": "Music", "kind": "music", "folders": [dir.path()] });
        let (status, library) = server
            .send(Method::POST, "/api/v1/libraries", Some(body))
            .await;
        assert_eq!(status, StatusCode::CREATED, "{library}");
        let id = library["id"].as_i64().unwrap();
        server.state.scanner.wait_idle(id).await;
        made.push((id, dir));
    }
    let ours = made.pop()?;
    Some((made.pop()?, ours))
}

#[tokio::test]
async fn linked_music_joins_this_servers_music() {
    let (den, home) = pair().await;
    let Some(((den_music, den_dir), (music, dir))) = music(&den, &home).await else {
        return;
    };
    lithium_server::loudness::pass(&den.state).await.unwrap();
    // Den knows how Alone sounds, and has a cover for Solo.
    let alone = ids(&den, den_music, "track", "Alone").await[0];
    sqlx::query(
        "INSERT OR REPLACE INTO track_sounds (item_id, file_id, model, vector, analyzed_at)
         SELECT item_id, id, 'test', zeroblob(960), datetime('now') FROM media_files WHERE item_id = ?",
    )
    .bind(alone)
    .execute(&den.state.db)
    .await
    .unwrap();
    sqlx::query("UPDATE items SET poster_remote = 'https://coverartarchive.org/solo.jpg' WHERE title = 'Solo'")
        .execute(&den.state.db)
        .await
        .unwrap();
    let link = link(&den, &home, vec![den_music], json!({})).await;
    assert_eq!(link["libraries"][0]["kind"], "music", "{link}");

    // Only with libraries of its kind, as for videos.
    let placed = place(&home, &link, json!(music)).await;
    assert_eq!(placed["libraries"][0]["titles"], 2, "{placed}");
    // Early is the same album: once, with Den's third song. Solo comes from Den.
    let early = ids(&home, music, "album", "Early").await;
    assert_eq!(early.len(), 1);
    assert_eq!(ids(&home, music, "artist", "Bea").await.len(), 1);
    assert_eq!(ids(&home, music, "track", "One").await.len(), 1);
    assert_eq!(ids(&home, music, "track", "Three").await.len(), 1);
    let solo = ids(&home, music, "album", "Solo").await[0];
    let one = ids(&home, music, "track", "One").await[0];
    let alone = ids(&home, music, "track", "Alone").await[0];

    // Home's own file plays first.
    let item = list(&home, &format!("/api/v1/items/{one}")).await;
    assert_eq!(item["files"][0]["server"], Value::Null, "{item}");
    assert_eq!(item["files"][1]["server"], "Den", "{item}");
    // Den's song shows what it is, and is levelled like the others.
    let item = list(&home, &format!("/api/v1/items/{alone}")).await;
    assert_eq!(item["files"][0]["server"], "Den", "{item}");
    assert!(item["track_gain"].is_number(), "{item}");
    let album = list(&home, &format!("/api/v1/items/{solo}")).await;
    assert!(album["poster_url"].is_string(), "{album}");
    let name: String = sqlx::query_scalar("SELECT path FROM played_files WHERE item_id = ?")
        .bind(alone)
        .fetch_one(&home.state.db)
        .await
        .unwrap();
    assert_eq!(name, "Alone.flac", "never Den's folders");
    let sound: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM track_sounds WHERE item_id = ? AND vector IS NOT NULL",
    )
    .bind(alone)
    .fetch_one(&home.state.db)
    .await
    .unwrap();
    assert_eq!(sound, 1);
    // Its lyrics are asked of Den, and it is found by a search.
    let lyrics = list(&home, &format!("/api/v1/items/{alone}/lyrics")).await;
    assert_eq!(lyrics["synced"][0]["text"], "All alone", "{lyrics}");
    let found = list(&home, "/api/v1/search?q=Dee").await;
    assert_eq!(found[0]["title"], "Dee", "{found}");

    // A second copy changes nothing, while Den's own info doesn't (it matches its music meanwhile).
    let mut compared = false;
    for _ in 0..20 {
        let theirs = items(&den, false).await;
        copy_again(&home, &link).await;
        let first = items(&home, true).await;
        copy_again(&home, &link).await;
        let second = items(&home, true).await;
        if theirs == items(&den, false).await {
            assert_eq!(first, second);
            compared = true;
            break;
        }
    }
    assert!(compared, "Den's info never settled");

    // Another edition (other songs) stays another album.
    song(den_dir.path(), ("Bea", "Early (Live)"), 1, "One (Live)");
    scan(&den, den_music).await;
    sync(&home, &link).await;
    assert_eq!(ids(&home, music, "album", "Early").await, early);
    assert_eq!(ids(&home, music, "album", "Early (Live)").await.len(), 1);

    // Solo is added here too: one album again, with its own file first, matched here.
    song(dir.path(), ("Dee", "Solo"), 1, "Alone");
    scan(&home, music).await;
    sync(&home, &link).await;
    let solo = ids(&home, music, "album", "Solo").await;
    assert_eq!(solo.len(), 1);
    let alone = ids(&home, music, "track", "Alone").await;
    assert_eq!(alone.len(), 1);
    let item = list(&home, &format!("/api/v1/items/{}", alone[0])).await;
    assert_eq!(item["files"][0]["server"], Value::Null, "{item}");
    assert_eq!(item["files"].as_array().unwrap().len(), 2, "{item}");
    let linked: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM items WHERE title IN ('Dee', 'Solo') AND metadata_status = 'linked'",
    )
    .fetch_one(&home.state.db)
    .await
    .unwrap();
    assert_eq!(linked, 0);

    // To a library of its own and back: the same songs, so favorites and playlists hold.
    let three = ids(&home, music, "track", "Three").await;
    let live = ids(&home, music, "track", "One (Live)").await;
    let placed = place(&home, &link, json!("new")).await;
    let made = placed["libraries"][0]["target_library_id"]
        .as_i64()
        .unwrap();
    assert_eq!(ids(&home, made, "track", "One (Live)").await, live);
    assert_eq!(ids(&home, made, "album", "Early").await.len(), 1);
    assert!(ids(&home, music, "track", "Three").await.is_empty());
    assert_eq!(three.len(), 1);
    place(&home, &link, json!(music)).await;
    assert_eq!(ids(&home, music, "track", "One (Live)").await, live);
    assert!(ids(&home, made, "artist", "Bea").await.is_empty());

    // Not shared any more: only Home's own is left.
    place(&home, &link, Value::Null).await;
    assert!(ids(&home, music, "track", "Three").await.is_empty());
    assert!(ids(&home, music, "album", "Early (Live)").await.is_empty());
    assert_eq!(ids(&home, music, "track", "One").await, [one]);
    let left: i64 = sqlx::query_scalar(
        "SELECT (SELECT count(*) FROM linked_sources) + (SELECT count(*) FROM track_sounds WHERE file_id < 0)",
    )
    .fetch_one(&home.state.db)
    .await
    .unwrap();
    assert_eq!(left, 0);
}

/// Copies all that `link` shares, changed or not.
async fn copy_again(home: &Server, link: &Value) {
    sqlx::query("UPDATE links SET stamp = NULL")
        .execute(&home.state.db)
        .await
        .unwrap();
    sync(home, link).await;
}

/// Every item, and when its info last changed; `linked`: only for those a link gave, as a server
/// matches its own meanwhile.
async fn items(server: &Server, linked: bool) -> Vec<(i64, String)> {
    sqlx::query_as(
        "SELECT id, iif(?1 AND link_id IS NULL, '', coalesce(metadata_updated_at, '')) FROM items ORDER BY id",
    )
    .bind(linked)
    .fetch_all(&server.state.db)
    .await
    .unwrap()
}

#[tokio::test]
async fn linked_songs_play_with_the_next_ones_loaded_as_one_stream() {
    let (den, home) = pair().await;
    let Some(((den_music, _d), (music, _m))) = music(&den, &home).await else {
        return;
    };
    let link = link(&den, &home, vec![den_music], json!({ "max_streams": 1 })).await;
    let placed = place(&home, &link, json!("new")).await;
    let shown = placed["libraries"][0]["target_library_id"]
        .as_i64()
        .unwrap();
    assert!(ids(&home, music, "track", "Alone").await.is_empty());
    let mut songs = Vec::new();
    for title in ["One", "Two", "Three", "Alone"] {
        let song = ids(&home, shown, "track", title).await[0];
        let item = list(&home, &format!("/api/v1/items/{song}")).await;
        songs.push(item["files"][0]["id"].as_i64().unwrap());
    }
    let (rita, rita_token) = common::create_user(&home.app, &home.token, "rita", "user").await;
    let access = format!("/api/v1/users/{rita}/libraries");
    home.send(
        Method::PUT,
        &access,
        Some(json!({ "library_ids": [shown] })),
    )
    .await;
    let play = async |token: &str, song: i64| {
        let path = format!("/api/v1/files/{song}/playback");
        let body = json!({ "capabilities": crate::transcode::chrome() });
        let response = common::call(&home.app, Method::POST, &path, Some(token), Some(body)).await;
        let status = response.status();
        (status, common::json(response).await)
    };

    // One after the other, each loaded while the one before plays: one stream on Den.
    let mut urls = Vec::new();
    for song in &songs {
        let (status, session) = play(&home.token, *song).await;
        assert_eq!(status, StatusCode::OK, "{session}");
        urls.push(session["url"].as_str().unwrap().to_owned());
    }
    for url in &urls[1..] {
        let response = common::call(&home.app, Method::GET, url, None, None).await;
        assert!(response.status().is_success(), "{url}");
        assert!(!common::text_bytes(response).await.is_empty());
    }
    // The fourth closed the first.
    for _ in 0..50 {
        if den.state.transcoder.active().len() == 3 {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    assert_eq!(den.state.transcoder.active().len(), 3);
    // Someone else is a second stream: one too many.
    let (status, busy) = play(&rita_token, songs[0]).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS, "{busy}");

    // Who may not see the library can't play its songs.
    home.send(Method::PUT, &access, Some(json!({ "library_ids": [] })))
        .await;
    assert_eq!(play(&rita_token, songs[0]).await.0, StatusCode::NOT_FOUND);

    // Den allows more: room for the app below.
    sqlx::query("UPDATE server_links SET max_streams = 3")
        .execute(&den.state.db)
        .await
        .unwrap();
    // A music app (Subsonic) streams it through Home: whole, in part, or as MP3; no download.
    let (status, made) = home.send(Method::POST, "/api/v1/me/subsonic", None).await;
    assert!(status.is_success(), "{made}");
    let password = made["password"].as_str().unwrap();
    let auth = format!("u=owner&p={password}&v=1.16.1&c=test&f=json");
    let found = list(&home, &format!("/rest/search3.view?{auth}&query=Alone")).await;
    let alone = &found["subsonic-response"]["searchResult3"]["song"][0];
    assert_eq!(alone["suffix"], "flac", "{found}");
    let id = alone["id"].as_str().unwrap();
    let app = async |method: &str, more: &str, range: Option<&str>| {
        let uri = format!("/rest/{method}?{auth}&id={id}{more}");
        let mut request = axum::http::Request::get(uri);
        if let Some(range) = range {
            request = request.header("range", range);
        }
        use tower::ServiceExt;
        let request = request.body(axum::body::Body::empty()).unwrap();
        home.app.clone().oneshot(request).await.unwrap()
    };
    let whole = app("stream.view", "&format=raw", None).await;
    assert_eq!(whole.status(), StatusCode::OK);
    let whole = common::text_bytes(whole).await;
    assert_eq!(&whole[..4], b"fLaC", "{}", String::from_utf8_lossy(&whole));
    let part = app("stream.view", "&format=raw", Some("bytes=0-3")).await;
    assert_eq!(part.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(common::text_bytes(part).await, b"fLaC");
    let mp3 = app("stream.view", "&format=mp3&maxBitRate=128", None).await;
    assert_eq!(mp3.headers()["content-type"], "audio/mpeg");
    assert!(common::text_bytes(mp3).await.len() > 1000);
    let download = app("download.view", "", None).await;
    assert_ne!(download.headers()["content-type"], "audio/flac", "refused");
}

#[tokio::test]
async fn music_goes_both_ways_and_older_servers_are_not_shown_any() {
    let (den, home) = pair().await;
    let Some(((den_music, _d), (music, _m))) = music(&den, &home).await else {
        return;
    };
    let link = link_both(&den, &home, den_music, json!({ "library_ids": [music] })).await;
    place(&home, &link, json!(music)).await;
    let back = its_link(&den, 1).await;
    place(&den, &back, json!(den_music)).await;
    // Both have both, and what came from the other never goes back to it.
    sync(&home, &link).await;
    let back = sync(&den, &back).await;
    assert_eq!(back["libraries"][0]["titles"], 1, "{back}");
    assert_eq!(ids(&den, den_music, "album", "Early").await.len(), 1);
    assert_eq!(ids(&den, den_music, "track", "Three").await.len(), 1);

    // A server from before this asks without `music`.
    let token = lithium_server::linked::link(&home.state, link["id"].as_i64().unwrap())
        .await
        .unwrap()
        .unwrap()
        .token;
    for (query, libraries) in [("", 0), ("?music=true", 1)] {
        let path = format!("/api/v1/federation/shared{query}");
        let response = common::call(&den.app, Method::GET, &path, Some(&token), None).await;
        let shared = common::json(response).await;
        let shared = shared["libraries"].as_array().unwrap();
        assert_eq!(shared.len(), libraries, "{shared:?}");
    }
}
