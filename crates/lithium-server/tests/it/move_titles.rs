use crate::common;

use std::path::Path;

use axum::Router;
use axum::http::{Method, StatusCode};
use common::{call, create_user, setup_owner};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use tempfile::TempDir;

struct Fixture {
    app: Router,
    state: AppState,
    token: String,
    _data: TempDir,
}

async fn fixture() -> Fixture {
    let (state, data) = common::state().await;
    let app = build_router(state.clone(), None);
    let token = setup_owner(&app).await;
    Fixture {
        app,
        state,
        token,
        _data: data,
    }
}

impl Fixture {
    async fn send(&self, method: Method, uri: &str, body: Option<Value>) -> (StatusCode, Value) {
        let response = call(&self.app, method, uri, Some(&self.token), body).await;
        let status = response.status();
        (
            status,
            serde_json::from_str(&common::text(response).await).unwrap_or(Value::Null),
        )
    }

    /// A library `name` of `kind` over `root` holding `files`, scanned.
    async fn library(&self, name: &str, kind: &str, root: &Path, files: &[&str]) -> i64 {
        for path in files {
            let path = root.join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, "x").unwrap();
        }
        let (status, library) = self
            .send(
                Method::POST,
                "/api/v1/libraries",
                Some(json!({ "name": name, "kind": kind, "folders": [root] })),
            )
            .await;
        assert_eq!(status, StatusCode::CREATED, "{library}");
        let id = library["id"].as_i64().unwrap();
        self.state.scanner.wait_idle(id).await;
        self.state.metadata.wait_idle().await;
        id
    }

    async fn item(&self, library: i64, kind: &str, title: &str) -> i64 {
        sqlx::query_scalar("SELECT id FROM items WHERE library_id = ? AND kind = ? AND title = ?")
            .bind(library)
            .bind(kind)
            .bind(title)
            .fetch_optional(&self.state.db)
            .await
            .unwrap()
            .unwrap_or_else(|| panic!("no {kind} {title} in library {library}"))
    }

    async fn move_to(&self, items: &[i64], library: i64) -> (StatusCode, Value) {
        let (status, moved) = self
            .send(
                Method::POST,
                "/api/v1/items/move",
                Some(json!({ "items": items, "library_id": library })),
            )
            .await;
        for id in [library] {
            self.state.scanner.wait_idle(id).await;
        }
        (status, moved)
    }

    /// The titles under a library: kind and title, sorted.
    async fn titles(&self, library: i64) -> Vec<String> {
        let mut found: Vec<String> = sqlx::query_scalar(
            "SELECT kind || ' ' || title FROM items WHERE library_id = ? AND kind IN ('movie', 'show', 'season', 'episode', 'artist', 'album', 'track')",
        )
        .bind(library)
        .fetch_all(&self.state.db)
        .await
        .unwrap();
        found.sort();
        found
    }

    async fn rescan(&self, library: i64) {
        let (status, _) = self
            .send(
                Method::POST,
                &format!("/api/v1/libraries/{library}/scan"),
                None,
            )
            .await;
        assert!(status.is_success());
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        self.state.scanner.wait_idle(library).await;
    }
}

/// Every file under `dir`, relative, sorted.
fn files(dir: &Path) -> Vec<String> {
    let mut out = Vec::new();
    let mut pending = vec![dir.to_path_buf()];
    while let Some(path) = pending.pop() {
        for entry in std::fs::read_dir(&path).unwrap() {
            let entry = entry.unwrap();
            if entry.file_type().unwrap().is_dir() {
                pending.push(entry.path());
            } else {
                out.push(
                    entry
                        .path()
                        .strip_prefix(dir)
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

#[tokio::test]
async fn a_movie_moves_with_its_folder_and_keeps_what_people_did_with_it() {
    let f = fixture().await;
    let (films, kids) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let from = f
        .library(
            "Films",
            "movies",
            films.path(),
            &[
                "Old Harbour (1981)/Old Harbour (1981).mkv",
                "Old Harbour (1981)/Old Harbour (1981).en.srt",
                "Old Harbour (1981)/poster.jpg",
                "Heat (1995)/Heat (1995).mkv",
            ],
        )
        .await;
    let to = f.library("Kids", "movies", kids.path(), &[]).await;
    let movie = f.item(from, "movie", "Old Harbour").await;
    let (status, _) = f
        .send(
            Method::PUT,
            &format!("/api/v1/items/{movie}/progress"),
            Some(json!({ "position": 5400.0, "duration": 6000.0 })),
        )
        .await;
    assert!(status.is_success());

    let (status, moved) = f.move_to(&[movie], to).await;
    assert_eq!(status, StatusCode::OK, "{moved}");
    assert_eq!(moved[0]["error"], Value::Null, "{moved}");
    assert_eq!(files(films.path()), ["Heat (1995)/Heat (1995).mkv"]);
    assert_eq!(
        files(kids.path()),
        [
            "Old Harbour (1981)/Old Harbour (1981).en.srt",
            "Old Harbour (1981)/Old Harbour (1981).mkv",
            "Old Harbour (1981)/poster.jpg",
        ]
    );
    // The same item, still watched; nothing new or gone once both are scanned again.
    f.rescan(from).await;
    f.rescan(to).await;
    assert_eq!(f.item(to, "movie", "Old Harbour").await, movie);
    assert_eq!(f.titles(from).await, ["movie Heat"]);
    assert_eq!(f.titles(to).await, ["movie Old Harbour"]);
    let (_, item) = f
        .send(Method::GET, &format!("/api/v1/items/{movie}"), None)
        .await;
    assert_eq!(item["watched"], true, "{item}");
    assert_eq!(item["library_id"], to, "{item}");

    // Back again: Films' place is free; a second move of it there is refused.
    let (_, moved) = f.move_to(&[movie], from).await;
    assert_eq!(moved[0]["error"], Value::Null, "{moved}");
    assert_eq!(files(kids.path()), Vec::<String>::new());
    let (_, moved) = f.move_to(&[movie], from).await;
    assert_eq!(moved[0]["error"], "it's already in that library");
}

#[tokio::test]
async fn a_show_moves_whole_and_loose_files_take_their_subtitles() {
    let f = fixture().await;
    let (series, kids) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let from = f
        .library(
            "Series",
            "shows",
            series.path(),
            &[
                "Long Road/Season 01/Long Road - S01E01.mkv",
                "Long Road/Season 02/Long Road - S02E01.mkv",
                "Long Road/tvshow.nfo",
                "Short Road/Season 01/Short Road - S01E01.mkv",
            ],
        )
        .await;
    let to = f.library("Kids shows", "shows", kids.path(), &[]).await;
    let show = f.item(from, "show", "Long Road").await;
    let (_, moved) = f.move_to(&[show], to).await;
    assert_eq!(moved[0]["error"], Value::Null, "{moved}");
    assert_eq!(
        files(kids.path()),
        [
            "Long Road/Season 01/Long Road - S01E01.mkv",
            "Long Road/Season 02/Long Road - S02E01.mkv",
            "Long Road/tvshow.nfo",
        ]
    );
    f.rescan(to).await;
    assert_eq!(f.titles(to).await.len(), 5, "{:?}", f.titles(to).await);
    assert_eq!(f.titles(from).await.len(), 3);

    // Two films loose in one folder: only the moved one goes, with its subtitles.
    let (films, other) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let from = f
        .library(
            "Films",
            "movies",
            films.path(),
            &[
                "Heat (1995).mkv",
                "Heat (1995).en.srt",
                "Heatwave (2020).mkv",
                "Heatwave (2020).srt",
            ],
        )
        .await;
    let to = f.library("Other films", "movies", other.path(), &[]).await;
    let heat = f.item(from, "movie", "Heat").await;
    let (_, moved) = f.move_to(&[heat], to).await;
    assert_eq!(moved[0]["error"], Value::Null, "{moved}");
    assert_eq!(
        files(other.path()),
        ["Heat (1995).en.srt", "Heat (1995).mkv"]
    );
    assert_eq!(
        files(films.path()),
        ["Heatwave (2020).mkv", "Heatwave (2020).srt"]
    );
}

#[tokio::test]
async fn refusals_say_why_and_change_nothing() {
    let f = fixture().await;
    let (films, kids, music) = (
        tempfile::tempdir().unwrap(),
        tempfile::tempdir().unwrap(),
        tempfile::tempdir().unwrap(),
    );
    let from = f
        .library(
            "Films",
            "movies",
            films.path(),
            &[
                "Heat (1995)/Heat (1995).mkv",
                "Alien (1979)/Alien (1979).mkv",
            ],
        )
        .await;
    let to = f
        .library(
            "Kids",
            "movies",
            kids.path(),
            &["Heat (1995)/Heat (1995).mkv"],
        )
        .await;
    let songs = f.library("Songs", "music", music.path(), &[]).await;
    let heat = f.item(from, "movie", "Heat").await;
    let alien = f.item(from, "movie", "Alien").await;

    // Another kind of library, a season, a person who isn't an admin.
    let (status, _) = f.move_to(&[heat], songs).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (_, lee) = create_user(&f.app, &f.token, "lee", "user").await;
    let response = call(
        &f.app,
        Method::POST,
        "/api/v1/items/move",
        Some(&lee),
        Some(json!({ "items": [heat], "library_id": to })),
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);

    // Heat is already there; Alien's folder name is taken by a file of yours.
    std::fs::create_dir_all(kids.path().join("Alien (1979)")).unwrap();
    std::fs::write(kids.path().join("Alien (1979)/notes.txt"), "mine").unwrap();
    let (status, moved) = f.move_to(&[heat, alien], to).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(moved[0]["error"], "it's already in Kids", "{moved}");
    assert_eq!(
        moved[1]["error"], "Alien (1979) is already in Kids",
        "{moved}"
    );
    assert_eq!(
        files(films.path()),
        [
            "Alien (1979)/Alien (1979).mkv",
            "Heat (1995)/Heat (1995).mkv"
        ]
    );
    assert_eq!(f.titles(from).await, ["movie Alien", "movie Heat"]);
}

#[tokio::test]
async fn an_album_joins_its_artist_there_or_brings_it() {
    let f = fixture().await;
    let (music, other) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let from = f
        .library(
            "Music",
            "music",
            music.path(),
            &[
                "Muse/Absolution/01 - Intro.mp3",
                "Muse/Drones/01 - Dead Inside.mp3",
                "Daft Punk/Discovery/01 - One More Time.mp3",
            ],
        )
        .await;
    let to = f
        .library(
            "Kids music",
            "music",
            other.path(),
            &["Daft Punk/Homework/01 - Daftendirekt.mp3"],
        )
        .await;
    let titles = f.titles(from).await;
    assert!(
        titles.contains(&"album Absolution".to_owned()),
        "{titles:?}"
    );
    let absolution = f.item(from, "album", "Absolution").await;
    let discovery = f.item(from, "album", "Discovery").await;
    let daft_there = f.item(to, "artist", "Daft Punk").await;
    let (_, moved) = f.move_to(&[absolution, discovery], to).await;
    assert_eq!(moved[0]["error"], Value::Null, "{moved}");
    assert_eq!(moved[1]["error"], Value::Null, "{moved}");
    f.rescan(from).await;
    f.rescan(to).await;
    // Discovery joined the Daft Punk there; Muse kept Drones here and is also there now.
    let parent = |id: i64| {
        sqlx::query_scalar::<_, Option<i64>>("SELECT parent_id FROM items WHERE id = ?")
            .bind(id)
            .fetch_one(&f.state.db)
    };
    assert_eq!(parent(discovery).await.unwrap(), Some(daft_there));
    assert_eq!(
        f.titles(from).await,
        ["album Drones", "artist Muse", "track Dead Inside"]
    );
    let there = f.titles(to).await;
    assert_eq!(
        there,
        [
            "album Absolution",
            "album Discovery",
            "album Homework",
            "artist Daft Punk",
            "artist Muse",
            "track Daftendirekt",
            "track Intro",
            "track One More Time",
        ]
    );
    // Daft Punk had nothing left here: gone from this library.
    assert!(
        files(music.path())
            .iter()
            .all(|f| !f.starts_with("Daft Punk/")),
        "{:?}",
        files(music.path())
    );
}

#[tokio::test]
async fn a_monitored_title_gets_its_new_parts_where_it_is_now() {
    let f = fixture().await;
    let (series, kids) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let from = f
        .library(
            "Series",
            "shows",
            series.path(),
            &["Long Road/Season 01/Long Road - S01E01.mkv"],
        )
        .await;
    let to = f.library("Kids shows", "shows", kids.path(), &[]).await;
    let show = f.item(from, "show", "Long Road").await;
    sqlx::query("UPDATE items SET external_ids = '{\"tvmaze\":\"42\"}' WHERE id = ?")
        .bind(show)
        .execute(&f.state.db)
        .await
        .unwrap();
    let wanted: i64 = sqlx::query_scalar(
        "INSERT INTO wanted (library_id, kind, provider, provider_id, title, added_at)
         VALUES (?, 'show', 'tvmaze', '42', 'Long Road', '2026-01-01T00:00:00Z') RETURNING id",
    )
    .bind(from)
    .fetch_one(&f.state.db)
    .await
    .unwrap();
    let (_, moved) = f.move_to(&[show], to).await;
    assert_eq!(moved[0]["error"], Value::Null, "{moved}");
    let library: i64 = sqlx::query_scalar("SELECT library_id FROM wanted WHERE id = ?")
        .bind(wanted)
        .fetch_one(&f.state.db)
        .await
        .unwrap();
    assert_eq!(library, to);
}
