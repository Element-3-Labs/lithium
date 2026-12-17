//! Downloading from a linked server: Home takes what Den shares and it lacks.
use std::path::Path;
use std::time::Duration;

use axum::http::{Method, StatusCode};
use serde_json::{Value, json};

use crate::federation::Server;
use crate::linked::{ids, library, link, list, music, pair, place, scan, sync, tmdb};

const COPY: Value = Value::Null;

async fn send(server: &Server, method: Method, path: &str, body: Value) -> (StatusCode, Value) {
    let body = (body != COPY).then_some(body);
    server.send(method, &format!("/api/v1{path}"), body).await
}

/// Whether Home's button shows on `item`.
async fn offered(home: &Server, item: i64) -> bool {
    list(home, &format!("/api/v1/items/{item}")).await["can_copy"] == true
}

/// Downloads `item`, and waits for it to end. Returns the download.
async fn download(home: &Server, item: i64, body: Value) -> Value {
    let (status, copy) = send(home, Method::POST, &format!("/items/{item}/copy"), body).await;
    assert_eq!(status, StatusCode::OK, "{copy}");
    ended(home, copy["id"].as_i64().unwrap()).await
}

async fn ended(home: &Server, id: i64) -> Value {
    for _ in 0..600 {
        let copies = list(home, "/api/v1/linked-copies").await;
        let copy = copies.as_array().unwrap().iter().find(|c| c["id"] == id);
        let copy = copy.expect("the download is listed").clone();
        if !["queued", "running"].contains(&copy["state"].as_str().unwrap()) {
            return copy;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("the download never ended");
}

/// The files below `dir`, sorted, as paths in it.
fn tree(dir: &Path) -> Vec<String> {
    fn walk(root: &Path, dir: &Path, out: &mut Vec<String>) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                walk(root, &path, out);
            } else {
                out.push(path.strip_prefix(root).unwrap().to_string_lossy().into());
            }
        }
    }
    let mut out = Vec::new();
    walk(dir, dir, &mut out);
    out.sort();
    out
}

/// Den lets (or not) Home download.
async fn allow(den: &Server, libraries: &[i64], can_copy: bool) {
    let links = list(den, "/api/v1/server-links").await;
    let body = json!({ "library_ids": libraries, "can_copy": can_copy });
    let path = format!("/server-links/{}", links[0]["id"]);
    let (status, answer) = send(den, Method::PUT, &path, body).await;
    assert!(status.is_success(), "{answer}");
}

#[tokio::test]
async fn an_album_is_downloaded_onto_the_title_already_shown() {
    let (den, home) = pair().await;
    let Some(((den_music, den_dir), (music, dir))) = music(&den, &home).await else {
        return;
    };
    std::fs::write(den_dir.path().join("Dee/Solo/cover.jpg"), b"a cover").unwrap();
    let link = link(&den, &home, vec![den_music], json!({})).await;
    place(&home, &link, json!(music)).await;
    let solo = ids(&home, music, "album", "Solo").await[0];
    let alone = ids(&home, music, "track", "Alone").await[0];
    let early = ids(&home, music, "album", "Early").await[0];

    // Off by default: no button, and Den gives nothing to who asks anyway.
    assert!(!offered(&home, solo).await);
    let (status, _) = send(
        &home,
        Method::POST,
        &format!("/items/{solo}/copy"),
        json!({}),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    allow(&den, &[den_music], true).await;
    sync(&home, &link).await;
    for item in [solo, alone, early] {
        assert!(offered(&home, item).await, "{item}");
    }
    let one = ids(&home, music, "track", "One").await[0];
    assert!(!offered(&home, one).await, "Home has it");

    // What people did with the song stays.
    let (status, playlist) =
        send(&home, Method::POST, "/playlists", json!({ "name": "Mine" })).await;
    assert!(status.is_success(), "{playlist}");
    let add = format!("/playlists/{}/items", playlist["id"]);
    let (status, answer) = send(&home, Method::POST, &add, json!({ "item_ids": [alone] })).await;
    assert!(status.is_success(), "{answer}");

    let plan = list(&home, &format!("/api/v1/items/{solo}/copy")).await;
    assert_eq!(plan["files"], 1, "{plan}");
    assert_eq!(plan["servers"], json!(["Den"]));
    assert_eq!(plan["libraries"][0]["id"], music);
    assert_eq!(plan["libraries"][0]["folder"], "Dee/Solo");
    let copy = download(&home, solo, json!({})).await;
    assert_eq!(copy["state"], "done", "{copy}");
    assert_eq!(copy["received"], copy["size"]);
    assert_eq!(
        tree(&dir.path().join("Dee")),
        ["Solo/01 Alone.flac", "Solo/01 Alone.lrc", "Solo/cover.jpg"]
    );
    assert_eq!(
        std::fs::read(dir.path().join("Dee/Solo/01 Alone.flac")).unwrap(),
        std::fs::read(den_dir.path().join("Dee/Solo/01 - Alone.flac")).unwrap()
    );
    assert!(!offered(&home, solo).await);

    // Early only lacked its third song.
    let copy = download(&home, early, json!({})).await;
    assert_eq!(
        (&copy["state"], &copy["files"]),
        (&json!("done"), &json!(1)),
        "{copy}"
    );

    // Den sees that it was downloaded, not by whom.
    let recent: Vec<bool> = sqlx::query_scalar("SELECT copied FROM link_plays")
        .fetch_all(&den.state.db)
        .await
        .unwrap();
    assert_eq!(recent, [true, true]);

    // The same titles, after other scans and once unlinked.
    scan(&home, music).await;
    sync(&home, &link).await;
    let path = format!("/linked-servers/{}", link["id"]);
    let (status, _) = send(&home, Method::DELETE, &path, COPY).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    scan(&home, music).await;
    assert_eq!(ids(&home, music, "album", "Solo").await, [solo]);
    assert_eq!(ids(&home, music, "track", "Alone").await, [alone]);
    assert_eq!(ids(&home, music, "album", "Early").await, [early]);
    assert_eq!(ids(&home, music, "track", "Three").await.len(), 1);
    let item = list(&home, &format!("/api/v1/items/{alone}")).await;
    assert_eq!(item["files"].as_array().unwrap().len(), 1, "{item}");
    assert_eq!(item["files"][0]["server"], Value::Null, "{item}");
    let kept: i64 = sqlx::query_scalar("SELECT count(*) FROM playlist_items WHERE item_id = ?")
        .bind(alone)
        .fetch_one(&home.state.db)
        .await
        .unwrap();
    assert_eq!(kept, 1);
}

#[tokio::test]
async fn films_and_episodes_are_named_as_an_import() {
    let (den, home) = pair().await;
    let (films, den_dir) = library(
        &den,
        "Films",
        "movies",
        &["ronin.1998.1080p.bluray.x264-grp/ronin.1998.1080p.bluray.x264-grp.mkv"],
        false,
    )
    .await;
    let release = den_dir.path().join("ronin.1998.1080p.bluray.x264-grp");
    std::fs::write(release.join("ronin.1998.1080p.bluray.x264-grp.en.srt"), "1").unwrap();
    std::fs::write(release.join("notes.txt"), "private").unwrap();
    tmdb(&den, "ronin", "8195").await;
    let (shows, _s) = library(
        &den,
        "Series",
        "shows",
        &["Dark/Dark.S01E01.720p.mkv", "Dark/Dark.S01E02.720p.mkv"],
        false,
    )
    .await;
    let (movies, dir) = library(&home, "Movies", "movies", &[], false).await;
    let link_one = link(&den, &home, vec![films], json!({ "can_copy": true })).await;
    place(&home, &link_one, json!(movies)).await;
    let ronin: i64 =
        sqlx::query_scalar("SELECT id FROM items WHERE library_id = ? AND kind = 'movie'")
            .bind(movies)
            .fetch_one(&home.state.db)
            .await
            .unwrap();

    // A name already taken isn't overwritten.
    let plan = list(&home, &format!("/api/v1/items/{ronin}/copy")).await;
    let folder = plan["libraries"][0]["folder"].as_str().unwrap().to_owned();
    assert_eq!(folder.to_lowercase(), "ronin (1998)");
    let copy = download(&home, ronin, json!({})).await;
    assert_eq!(copy["state"], "done", "{copy}");
    let files = tree(dir.path());
    assert_eq!(files.len(), 2, "{files:?}");
    assert!(files.iter().all(|f| f.starts_with(&folder)), "{files:?}");
    let (film, subtitle) = (
        files.iter().find(|f| f.ends_with(".mkv")).unwrap(),
        files.iter().find(|f| f.ends_with(".en.srt")).unwrap(),
    );
    assert_eq!(
        film.trim_end_matches(".mkv"),
        subtitle.trim_end_matches(".en.srt")
    );
    scan(&home, movies).await;
    let item = list(&home, &format!("/api/v1/items/{ronin}")).await;
    assert_eq!(item["files"][0]["server"], Value::Null, "{item}");
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM items WHERE library_id = ?")
        .bind(movies)
        .fetch_one(&home.state.db)
        .await
        .unwrap();
    assert_eq!(count, 1, "no second Ronin");

    // Shown in a library of the link's own, which has no folder: one that has is needed.
    allow(&den, &[shows], true).await;
    let synced = sync(&home, &link_one).await;
    let placed = place(&home, &synced, json!("new")).await;
    let made = placed["libraries"][0]["target_library_id"]
        .as_i64()
        .unwrap();
    let dark = ids(&home, made, "show", "Dark").await[0];
    let plan = list(&home, &format!("/api/v1/items/{dark}/copy")).await;
    assert_eq!(
        (&plan["files"], &plan["libraries"]),
        (&json!(2), &json!([])),
        "{plan}"
    );
    let (status, _) = send(
        &home,
        Method::POST,
        &format!("/items/{dark}/copy"),
        json!({}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (tv, tv_dir) = library(&home, "TV", "shows", &[], false).await;
    let copy = download(&home, dark, json!({ "library_id": tv })).await;
    assert_eq!(copy["state"], "done", "{copy}");
    let files = tree(tv_dir.path());
    assert_eq!(files.len(), 2, "{files:?}");
    assert!(files[0].starts_with("Dark/Season 01/E01"), "{files:?}");
    assert_eq!(ids(&home, tv, "show", "Dark").await.len(), 1);
    assert!(!offered(&home, dark).await, "it is here");
}

#[tokio::test]
async fn a_download_goes_on_where_it_stopped_and_den_decides() {
    let (den, home) = pair().await;
    let (films, _d) = library(
        &den,
        "Films",
        "movies",
        &[
            "Heat (1995)/Heat (1995).mkv",
            "Ronin (1998)/Ronin (1998).mkv",
        ],
        false,
    )
    .await;
    let (movies, dir) = library(&home, "Movies", "movies", &[], false).await;
    let link = link(&den, &home, vec![films], json!({ "can_copy": true })).await;
    place(&home, &link, json!(movies)).await;
    let heat = ids(&home, movies, "movie", "Heat").await[0];
    let ronin = ids(&home, movies, "movie", "Ronin").await[0];

    // Stopped with the server after 3 bytes (marked, to know them again).
    let (copy, file): (i64, i64) = {
        let copy: i64 = sqlx::query_scalar(
            "INSERT INTO linked_copies (item_id, title, library_id, state, created_at) VALUES (?, 'Heat', ?, 'running', '') RETURNING id",
        )
        .bind(heat)
        .bind(movies)
        .fetch_one(&home.state.db)
        .await
        .unwrap();
        let file = sqlx::query_scalar(
            "INSERT INTO linked_copy_files (copy_id, item_id, link_id, server_name, remote_file_id, size)
             SELECT ?, item_id, link_id, 'Den', remote_file_id, size FROM linked_sources WHERE item_id = ? RETURNING id",
        )
        .bind(copy)
        .bind(heat)
        .fetch_one(&home.state.db)
        .await
        .unwrap();
        (copy, file)
    };
    let staging = lithium_server::linked::copy::staging(&home.state, copy)
        .await
        .unwrap();
    let part = staging.join(file.to_string());
    std::fs::create_dir_all(&part).unwrap();
    std::fs::write(part.join("Heat (1995).mkv"), "XYZ").unwrap();
    let plan = list(&home, &format!("/api/v1/items/{heat}/copy")).await;
    assert_eq!(
        (&plan["files"], &plan["current"]["id"]),
        (&json!(0), &json!(copy)),
        "{plan}"
    );
    lithium_server::linked::copy::resume(home.state.clone());
    tokio::time::sleep(Duration::from_millis(100)).await;
    let done = ended(&home, copy).await;
    assert_eq!(done["state"], "done", "{done}");
    let file = tree(dir.path()).pop().unwrap();
    assert_eq!(
        std::fs::read_to_string(dir.path().join(file)).unwrap(),
        "XYZ really a video"
    );
    assert!(!staging.exists());

    // Den changes its mind: it fails with the reason, and goes on once allowed again.
    allow(&den, &[films], false).await;
    let copy = download(&home, ronin, json!({})).await;
    assert_eq!(copy["state"], "failed", "{copy}");
    assert!(
        copy["error"].as_str().unwrap().contains("Den doesn't let"),
        "{copy}"
    );
    allow(&den, &[films], true).await;
    let id = copy["id"].as_i64().unwrap();
    let (status, _) = send(
        &home,
        Method::POST,
        &format!("/linked-copies/{id}/resume"),
        COPY,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(ended(&home, id).await["state"], "done");
    // Off the list, it is still known to be here.
    let (status, _) = send(&home, Method::DELETE, &format!("/linked-copies/{id}"), COPY).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert!(!offered(&home, ronin).await);

    // Only a linked server's account reads the files, and only what is shared with it.
    let (_, any) = library(&den, "Private", "movies", &["Secret (2001).mkv"], false).await;
    let secret: i64 = sqlx::query_scalar("SELECT id FROM media_files WHERE path LIKE '%Secret%'")
        .fetch_one(&den.state.db)
        .await
        .unwrap();
    let (status, _) = send(
        &den,
        Method::GET,
        &format!("/federation/files/{secret}"),
        COPY,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    drop(any);
    let from = lithium_server::linked::link(&home.state, link["id"].as_i64().unwrap())
        .await
        .unwrap()
        .unwrap();
    let asked: Result<Value, _> = lithium_server::linked::get(
        &home.state,
        &from,
        &format!("/api/v1/federation/files/{secret}/0"),
    )
    .await;
    assert!(asked.is_err());

    // One that waits for Den says why it never comes, once unlinked.
    sqlx::query("UPDATE linked_copies SET state = 'waiting', hidden = 0 WHERE id = ?")
        .bind(id)
        .execute(&home.state.db)
        .await
        .unwrap();
    sqlx::query("UPDATE linked_copy_files SET path = NULL WHERE copy_id = ?")
        .bind(id)
        .execute(&home.state.db)
        .await
        .unwrap();
    let path = format!("/linked-servers/{}", link["id"]);
    send(&home, Method::DELETE, &path, COPY).await;
    let copy = ended(&home, id).await;
    assert_eq!(copy["error"], "Den isn't linked any more", "{copy}");
}
