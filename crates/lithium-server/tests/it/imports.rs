//! "Import media": files uploaded in pieces into a library, then matched or described by hand.

use crate::common;
use crate::metadata::{Fixture, fixture};

use std::path::{Path, PathBuf};

use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use common::{call, create_library, create_user};
use serde_json::{Value, json};
use tempfile::TempDir;
use tower::ServiceExt;

const IMPORTS: &str = "/api/v1/imports";

async fn send(f: &Fixture, method: Method, uri: &str, body: Option<Value>) -> (StatusCode, Value) {
    let response = call(&f.app, method, uri, Some(&f.token), body).await;
    let status = response.status();
    let text = common::text(response).await;
    (status, serde_json::from_str(&text).unwrap_or(Value::Null))
}

async fn put(f: &Fixture, uri: &str, bytes: &[u8]) -> (StatusCode, Value) {
    let request = Request::builder()
        .method(Method::PUT)
        .uri(uri)
        .header(header::AUTHORIZATION, format!("Bearer {}", f.token))
        .body(Body::from(bytes.to_vec()))
        .unwrap();
    let response = f.app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let text = common::text(response).await;
    (status, serde_json::from_str(&text).unwrap_or(Value::Null))
}

async fn empty_library(f: &Fixture, kind: &str) -> (i64, TempDir) {
    let media = tempfile::tempdir().unwrap();
    let library = create_library(&f.app, &f.token, kind, media.path()).await;
    let id = library["id"].as_i64().unwrap();
    f.settle(id).await;
    (id, media)
}

/// Starts an import and uploads all of `files`.
async fn upload(f: &Fixture, library: i64, files: &[(&str, &[u8])]) -> String {
    let list: Vec<Value> = files
        .iter()
        .map(|(name, bytes)| json!({ "name": name, "size": bytes.len() }))
        .collect();
    let body = json!({ "library_id": library, "files": list });
    let (status, import) = send(f, Method::POST, IMPORTS, Some(body)).await;
    assert_eq!(status, StatusCode::CREATED, "{import}");
    let id = import["id"].as_str().unwrap().to_owned();
    for (n, (_, bytes)) in files.iter().enumerate() {
        let (status, answer) = put(f, &format!("{IMPORTS}/{id}/files/{n}?offset=0"), bytes).await;
        assert_eq!(status, StatusCode::NO_CONTENT, "{answer}");
    }
    id
}

/// Finishes an import and waits for its end.
async fn finish(f: &Fixture, library: i64, id: &str, body: Value) -> Value {
    let (status, answer) = send(
        f,
        Method::POST,
        &format!("{IMPORTS}/{id}/finish"),
        Some(body),
    )
    .await;
    assert_eq!(status, StatusCode::ACCEPTED, "{answer}");
    for _ in 0..400 {
        let (_, now) = send(f, Method::GET, &format!("{IMPORTS}/{id}"), None).await;
        if now["state"] != "importing" {
            f.settle(library).await;
            return now;
        }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    panic!("the import didn't finish");
}

fn tree(dir: &Path) -> Vec<String> {
    let mut out = Vec::new();
    let mut pending: Vec<PathBuf> = vec![dir.into()];
    while let Some(path) = pending.pop() {
        for entry in std::fs::read_dir(&path).unwrap().flatten() {
            if entry.path().is_dir() {
                pending.push(entry.path());
            } else {
                let path = entry.path();
                out.push(
                    path.strip_prefix(dir)
                        .unwrap()
                        .to_string_lossy()
                        .into_owned(),
                );
            }
        }
    }
    out.sort();
    out
}

fn png() -> Vec<u8> {
    let mut bytes = Vec::new();
    image::RgbImage::from_pixel(40, 60, image::Rgb([10, 90, 200]))
        .write_to(
            &mut std::io::Cursor::new(&mut bytes),
            image::ImageFormat::Png,
        )
        .unwrap();
    bytes
}

fn mp3() -> Vec<u8> {
    let mut frame = vec![0u8; 417];
    frame[..4].copy_from_slice(&[0xFF, 0xFB, 0x90, 0x64]);
    frame.repeat(20)
}

#[tokio::test]
async fn a_documentary_described_by_hand_stays_what_it_is() {
    let f = fixture().await;
    f.set_tmdb_key("test-key").await;
    let (library, media) = empty_library(&f, "movies").await;
    // TMDB has a famous film of this very name and year.
    let id = upload(
        &f,
        library,
        &[
            ("the.matrix.docu.mkv", b"video"),
            ("the.matrix.docu.en.srt", b"subs"),
        ],
    )
    .await;
    assert_eq!(
        put(&f, &format!("{IMPORTS}/{id}/poster"), &png()).await.0,
        StatusCode::NO_CONTENT
    );
    let details = json!({ "title": "The Matrix", "year": 1999, "air_date": "1999-05-01", "overview": "How it was <made> & shot.",
        "tagline": "Behind", "genres": ["Documentary"], "studios": ["Our club"] });
    let done = finish(&f, library, &id, json!({ "details": details })).await;
    assert_eq!(done["state"], "done", "{done}");
    let dir = "The Matrix (1999)/The Matrix (1999)";
    let files = tree(media.path());
    assert_eq!(
        files,
        [
            format!("{dir}-poster.jpg"),
            format!("{dir}.en.srt"),
            format!("{dir}.mkv"),
            format!("{dir}.nfo")
        ]
    );
    let item = f.get(&format!("/api/v1/items/{}", done["item_id"])).await;
    let check = |item: &Value| {
        assert_eq!(item["metadata_status"], "local", "{item}");
        assert_eq!(item["overview"], "How it was <made> & shot.");
        assert_eq!(item["tagline"], "Behind");
        assert_eq!(item["genres"], json!(["Documentary"]));
        assert_eq!(item["studios"], json!(["Our club"]));
        assert!(item["external_ids"]["tmdb"].is_null());
        assert!(item["poster_url"].is_string());
    };
    check(&item);
    assert_eq!(f.requests("/tmdb/search"), 0, "nothing is searched for it");
    let (_, matches) = send(&f, Method::GET, "/api/v1/matches", None).await;
    assert_eq!(matches["unmatched"], 0, "{matches}");

    // "Replace all info", then an edit in the app, which the NFO follows.
    let uri = format!("/api/v1/items/{}/metadata", done["item_id"]);
    send(
        &f,
        Method::POST,
        &format!("{uri}/refresh?mode=replace"),
        None,
    )
    .await;
    f.settle(library).await;
    check(&f.get(&format!("/api/v1/items/{}", done["item_id"])).await);
    let edit = json!({ "title": "Making The Matrix", "tags": ["Ours"] });
    let (status, _) = send(&f, Method::PATCH, &uri, Some(edit)).await;
    assert_eq!(status, StatusCode::OK);
    let text = std::fs::read_to_string(media.path().join(format!("{dir}.nfo"))).unwrap();
    let nfo = lithium_server::metadata::nfo::parse(&text).unwrap();
    assert_eq!(nfo.title.as_deref(), Some("Making The Matrix"));
    assert_eq!(nfo.studios, ["Our club"]);
    assert!(nfo.locked && text.contains(lithium_server::metadata::nfo::ADDED));

    // Another server reading the same folder finds the same title.
    let other = fixture().await;
    other.set_tmdb_key("test-key").await;
    let again = create_library(&other.app, &other.token, "movies", media.path()).await;
    let again = again["id"].as_i64().unwrap();
    other.settle(again).await;
    let top = other.top(again).await;
    assert_eq!(top[0]["title"], "Making The Matrix");
    assert_eq!(top[0]["metadata_status"], "local");
    assert_eq!(other.requests("/tmdb/search"), 0);
    // The upload's own folder is gone.
    assert_eq!(send(&f, Method::GET, IMPORTS, None).await.1, json!([]));
}

#[tokio::test]
async fn a_film_matched_to_tmdb_and_one_of_the_same_name() {
    let f = fixture().await;
    let (library, media) = empty_library(&f, "movies").await;
    let id = upload(&f, library, &[("whatever.1080p.mkv", b"video")]).await;
    let finish_uri = format!("{IMPORTS}/{id}/finish");
    // Without a key, films can't be matched; nothing is lost.
    let body = json!({ "provider_id": "603" });
    let (status, _) = send(&f, Method::POST, &finish_uri, Some(body.clone())).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    f.set_tmdb_key("test-key").await;
    let unknown = json!({ "provider_id": "404404" });
    let (status, _) = send(&f, Method::POST, &finish_uri, Some(unknown)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let done = finish(&f, library, &id, body).await;
    assert_eq!(done["state"], "done", "{done}");
    let item = f.get(&format!("/api/v1/items/{}", done["item_id"])).await;
    assert_eq!(item["title"], "The Matrix");
    assert_eq!(item["external_ids"]["tmdb"], "603");
    let video = "The Matrix (1999)/The Matrix (1999) - WEB-DL 1080p.mkv";
    assert!(
        tree(media.path()).contains(&video.to_owned()),
        "{:?}",
        tree(media.path())
    );

    // By hand, the same title and year would join that film: refused, and still there to fix.
    let id = upload(&f, library, &[("mine.mkv", b"another")]).await;
    let same = json!({ "details": { "title": "The Matrix", "year": 1999 } });
    let (status, answer) = send(
        &f,
        Method::POST,
        &format!("{IMPORTS}/{id}/finish"),
        Some(same),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT, "{answer}");
    let done = finish(&f, library, &id, json!({ "details": { "title": "Mine" } })).await;
    assert_eq!(done["state"], "done", "{done}");
    assert_eq!(std::fs::read(media.path().join(video)).unwrap(), b"video");
}

#[tokio::test]
async fn show_episodes_by_hand_then_more_of_them_and_a_matched_show() {
    let f = fixture().await;
    let (library, media) = empty_library(&f, "shows").await;
    let id = upload(
        &f,
        library,
        &[("part one.mkv", b"1"), ("part two.mkv", b"22")],
    )
    .await;
    let details = json!({ "title": "Our Valley", "year": 2020, "overview": "Four seasons." });
    let missing =
        json!({ "details": details, "files": [{ "file": 0, "season": 1, "episode": 1 }] });
    let uri = format!("{IMPORTS}/{id}/finish");
    let (status, _) = send(&f, Method::POST, &uri, Some(missing)).await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "each video needs its numbers"
    );
    put(&f, &format!("{IMPORTS}/{id}/poster"), &png()).await;
    let files = json!([{ "file": 0, "season": 1, "episode": 1, "title": "Spring" }, { "file": 1, "season": 1, "episode": 2, "title": "Summer" }]);
    let done = finish(
        &f,
        library,
        &id,
        json!({ "details": details, "files": files }),
    )
    .await;
    assert_eq!(done["state"], "done", "{done}");
    let show = &f.top(library).await[0];
    assert_eq!(
        (&show["id"], &show["title"]),
        (&done["item_id"], &json!("Our Valley"))
    );
    assert_eq!(show["overview"], "Four seasons.");
    assert_eq!(show["metadata_status"], "local");

    // More episodes join it, by its id.
    let id = upload(&f, library, &[("x.mkv", b"333")]).await;
    let more = json!({ "item_id": done["item_id"], "files": [{ "file": 0, "season": 1, "episode": 3, "title": "Autumn" }] });
    let joined = finish(&f, library, &id, more).await;
    assert_eq!(joined["item_id"], done["item_id"], "{joined}");
    let season = f.children(&done["item_id"]).await;
    let episodes = f.children(&season[0]["id"]).await;
    let titles: Vec<&str> = episodes
        .iter()
        .map(|e| e["title"].as_str().unwrap())
        .collect();
    assert_eq!(titles, ["Spring", "Summer", "Autumn"]);
    let files = tree(media.path());
    for file in ["Our Valley/tvshow.nfo", "Our Valley/poster.jpg"] {
        assert!(files.contains(&file.to_owned()), "{files:?}");
    }

    let id = upload(&f, library, &[("bb.mkv", b"4444")]).await;
    let bb = json!({ "provider_id": "169", "files": [{ "file": 0, "season": 1, "episode": 2 }] });
    let done = finish(&f, library, &id, bb).await;
    assert_eq!(done["state"], "done", "{done}");
    let show = f.get(&format!("/api/v1/items/{}", done["item_id"])).await;
    assert_eq!(show["external_ids"]["tvmaze"], "169");
    let named = "Breaking Bad/Season 01/E02 Cat's in the Bag....mkv";
    let files = tree(media.path());
    assert!(
        files.iter().any(|p| p.starts_with(&named[..42])),
        "{files:?}"
    );
}

#[tokio::test]
async fn an_untagged_album_and_a_video() {
    let f = fixture().await;
    let (library, media) = empty_library(&f, "music").await;
    let song = mp3();
    let id = upload(
        &f,
        library,
        &[("a.mp3", &song), ("b.mp3", &song), ("cover.png", &png())],
    )
    .await;
    let files = json!([{ "file": 0, "track": 1, "title": "Dawn" }, { "file": 1, "track": 2, "title": "Dusk" }]);
    let mut body = json!({ "details": { "title": "Field Notes", "year": 2021, "genres": ["Ambient"] }, "files": files });
    let uri = format!("{IMPORTS}/{id}/finish");
    let (status, _) = send(&f, Method::POST, &uri, Some(body.clone())).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "an album needs its artist");
    body["artist"] = json!("The Neighbours");
    let done = finish(&f, library, &id, body).await;
    assert_eq!(done["state"], "done", "{done}");
    let files = tree(media.path());
    let dir = "The Neighbours/Field Notes (2021)";
    assert_eq!(
        files,
        [
            format!("{dir}/01 Dawn.mp3"),
            format!("{dir}/02 Dusk.mp3"),
            format!("{dir}/album.nfo"),
            format!("{dir}/cover.png")
        ]
    );
    let album = f.get(&format!("/api/v1/items/{}", done["item_id"])).await;
    assert_eq!(
        (&album["kind"], &album["title"]),
        (&json!("album"), &json!("Field Notes"))
    );
    let tracks = f.children(&done["item_id"]).await;
    assert_eq!(
        (&tracks[0]["title"], &tracks[1]["title"]),
        (&json!("Dawn"), &json!("Dusk"))
    );

    let (library, media) = empty_library(&f, "other").await;
    for expected in ["Wedding (2018).mkv", "Wedding (2018) (2).mkv"] {
        let bytes = expected.as_bytes();
        let id = upload(&f, library, &[("dsc_01.mkv", bytes)]).await;
        let details = json!({ "title": "Wedding", "year": 2018, "overview": "In June.", "tagline": "Yes", "studios": ["Uncle Bob"] });
        let done = finish(&f, library, &id, json!({ "details": details })).await;
        assert_eq!(done["state"], "done", "{done}");
        let path = media.path().join("Wedding (2018)").join(expected);
        assert_eq!(std::fs::read(&path).unwrap(), bytes, "never overwritten");
        assert!(path.with_extension("nfo").exists());
        let video = f.get(&format!("/api/v1/items/{}", done["item_id"])).await;
        assert_eq!(
            (&video["title"], &video["overview"]),
            (&json!("Wedding"), &json!("In June."))
        );
        assert_eq!(
            (&video["tagline"], &video["studios"]),
            (&json!("Yes"), &json!(["Uncle Bob"]))
        );
    }
}

#[tokio::test]
async fn an_upload_goes_on_where_it_stopped() {
    let f = fixture().await;
    let (library, media) = empty_library(&f, "movies").await;
    let body =
        json!({ "library_id": library, "files": [{ "name": "../../Film.mkv", "size": 10 }] });
    let (status, import) = send(&f, Method::POST, IMPORTS, Some(body)).await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(import["files"][0]["name"], "Film.mkv");
    let id = import["id"].as_str().unwrap();
    let file = |offset: u64| format!("{IMPORTS}/{id}/files/0?offset={offset}");
    assert_eq!(put(&f, &file(0), b"0123").await.0, StatusCode::NO_CONTENT);
    let (status, answer) = put(&f, &file(0), b"0123").await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(answer["detail"], "4 bytes received");
    let (_, list) = send(&f, Method::GET, IMPORTS, None).await;
    assert_eq!(list[0]["files"][0]["received"], 4);
    let done = json!({ "details": { "title": "Film" } });
    let (status, _) = send(
        &f,
        Method::POST,
        &format!("{IMPORTS}/{id}/finish"),
        Some(done.clone()),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "not all there");
    let (status, _) = put(&f, &file(4), b"456789 and more").await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "more than announced");
    assert_eq!(put(&f, &file(4), b"456789").await.0, StatusCode::NO_CONTENT);
    let ended = finish(&f, library, id, done).await;
    assert_eq!(ended["state"], "done", "{ended}");
    assert_eq!(
        std::fs::read(media.path().join("Film/Film.mkv")).unwrap(),
        b"0123456789"
    );

    // Cancelled: nothing is left.
    let id = upload(&f, library, &[("Other.mkv", b"x")]).await;
    let uri = format!("{IMPORTS}/{id}");
    assert_eq!(
        send(&f, Method::DELETE, &uri, None).await.0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        send(&f, Method::GET, &uri, None).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        send(&f, Method::GET, &format!("{IMPORTS}/..%2f.."), None)
            .await
            .0,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn what_cant_be_imported_is_refused() {
    let f = fixture().await;
    let (movies, _media) = empty_library(&f, "movies").await;
    let radio = json!({ "name": "Radio", "kind": "radio", "folders": [] });
    let (_, radio) = send(&f, Method::POST, "/api/v1/libraries", Some(radio)).await;
    let film = json!([{ "name": "Film.mkv", "size": 5 }]);
    for (library, files) in [
        (json!(movies), json!([{ "name": "run.exe", "size": 5 }])),
        (json!(movies), json!([{ "name": "Film.en.srt", "size": 5 }])),
        (json!(movies), json!([])),
        (
            json!(movies),
            json!([{ "name": "A.mkv", "size": 5 }, { "name": "B.mkv", "size": 5 }]),
        ),
        (radio["id"].clone(), film.clone()),
    ] {
        let body = json!({ "library_id": library, "files": files });
        let (status, answer) = send(&f, Method::POST, IMPORTS, Some(body.clone())).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}: {answer}");
    }
    let (_, sam) = create_user(&f.app, &f.token, "sam", "user").await;
    let body = json!({ "library_id": movies, "files": film });
    let response = call(&f.app, Method::POST, IMPORTS, Some(&sam), Some(body)).await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
}
