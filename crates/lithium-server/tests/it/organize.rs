use crate::common;

use std::path::Path;

use axum::Router;
use axum::http::{Method, StatusCode};
use common::{call, create_library, json, setup_owner};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use tempfile::TempDir;

struct Fixture {
    app: Router,
    state: AppState,
    token: String,
    _data: TempDir,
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

    /// A library of `files` (path, content), scanned, with its titles marked identified.
    async fn library(&self, kind: &str, root: &Path, files: &[(&str, &str)]) -> i64 {
        for (path, content) in files {
            let path = root.join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, content).unwrap();
        }
        let library = create_library(&self.app, &self.token, kind, root).await;
        let id = library["id"].as_i64().unwrap();
        self.state.scanner.wait_idle(id).await;
        self.state.metadata.wait_idle().await;
        sqlx::query(
            "UPDATE items SET metadata_status = 'matched' WHERE library_id = ? AND kind IN ('movie', 'show')
             AND title NOT LIKE 'Unknown%'",
        )
        .bind(id)
        .execute(&self.state.db)
        .await
        .unwrap();
        id
    }

    async fn preview(&self, library: i64) -> Value {
        let (status, run) = self
            .send(
                Method::POST,
                &format!("/api/v1/libraries/{library}/organize"),
                None,
            )
            .await;
        assert_eq!(status, StatusCode::CREATED, "{run}");
        run
    }

    /// Applies a run and waits for it to finish.
    async fn apply(&self, run: &Value) -> Value {
        let (status, applied) = self
            .send(
                Method::POST,
                &format!("/api/v1/organize/{}/apply", run["id"]),
                None,
            )
            .await;
        assert_eq!(status, StatusCode::ACCEPTED, "{applied}");
        for _ in 0..200 {
            let (_, now) = self
                .send(
                    Method::GET,
                    &format!("/api/v1/organize/{}", run["id"]),
                    None,
                )
                .await;
            if now["state"] != "applying" {
                self.state
                    .scanner
                    .wait_idle(run["library_id"].as_i64().unwrap())
                    .await;
                return now;
            }
            tokio::time::sleep(std::time::Duration::from_millis(25)).await;
        }
        panic!("the run didn't finish");
    }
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

/// Every file under `dir` (relative path, content).
fn snapshot(dir: &Path) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut pending = vec![dir.to_path_buf()];
    while let Some(path) = pending.pop() {
        for entry in std::fs::read_dir(&path).unwrap() {
            let entry = entry.unwrap();
            if entry.file_type().unwrap().is_dir() {
                pending.push(entry.path());
            } else {
                out.push((
                    entry
                        .path()
                        .strip_prefix(dir)
                        .unwrap()
                        .to_string_lossy()
                        .into_owned(),
                    std::fs::read_to_string(entry.path()).unwrap_or_default(),
                ));
            }
        }
    }
    out.sort();
    out
}

fn entry<'a>(run: &'a Value, from: &str) -> &'a Value {
    run["entries"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["from"] == from)
        .unwrap_or_else(|| panic!("no entry for {from}: {run}"))
}

#[tokio::test]
async fn shows_are_previewed_moved_with_their_state_and_undone() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    let root = media.path();
    let shows = f
        .library(
            "shows",
            root,
            &[
                ("breaking.bad.s01e01.720p.mkv", "one"),
                ("breaking.bad.s01e01.720p.en.srt", "subs"),
                ("breaking.bad.s01e01.720p-thumb.jpg", "thumb"),
                ("Breaking Bad/Season 1/Breaking.Bad.S01E02.mkv", "two"),
                ("Breaking Bad/poster.jpg", "poster"),
                ("Unknown Show/S01E01.mkv", "who"),
            ],
        )
        .await;
    // As metadata matching would name them.
    for sql in [
        "UPDATE items SET title = 'Breaking Bad' WHERE kind = 'show' AND lower(title) = 'breaking bad'",
        "UPDATE items SET title = 'Pilot' WHERE kind = 'episode' AND index_number = 1
         AND parent_id IN (SELECT s.id FROM items s JOIN items sh ON sh.id = s.parent_id WHERE sh.title = 'Breaking Bad')",
    ] {
        sqlx::query(sql).execute(&f.state.db).await.unwrap();
    }
    let (status, _) = f
        .send(
            Method::PATCH,
            &format!("/api/v1/libraries/{shows}"),
            Some(json!({ "episode_template": "{show}/Season {season}/{show} - S{season}E{episode}[ - {episode_title}]" })),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    let episode2: (i64,) =
        sqlx::query_as("SELECT item_id FROM media_files WHERE path LIKE '%S01E02.mkv'")
            .fetch_one(&f.state.db)
            .await
            .unwrap();
    let watched = f
        .send(
            Method::PUT,
            &format!("/api/v1/items/{}/watched", episode2.0),
            None,
        )
        .await;
    assert!(watched.0.is_success(), "{watched:?}");

    let before = snapshot(root);
    let run = f.preview(shows).await;
    assert_eq!(snapshot(root), before, "a preview changes nothing");
    assert_eq!(run["state"], "planned");
    let show = sqlx::query_scalar::<_, String>(
        "SELECT title FROM items WHERE kind = 'show' AND library_id = ? AND title NOT LIKE 'Unknown%'",
    )
    .bind(shows)
    .fetch_one(&f.state.db)
    .await
    .unwrap();
    let pilot = entry(&run, "breaking.bad.s01e01.720p.mkv");
    assert_eq!(pilot["status"], "move", "{run}");
    assert_eq!(
        pilot["to"],
        format!("{show}/Season 01/{show} - S01E01 - Pilot.mkv")
    );
    let subs = entry(&run, "breaking.bad.s01e01.720p.en.srt");
    assert_eq!(subs["kind"], "sidecar");
    assert_eq!(
        subs["to"],
        format!("{show}/Season 01/{show} - S01E01 - Pilot.en.srt")
    );
    assert_eq!(
        entry(&run, "breaking.bad.s01e01.720p-thumb.jpg")["to"],
        format!("{show}/Season 01/{show} - S01E01 - Pilot-thumb.jpg")
    );
    assert_eq!(entry(&run, "Unknown Show/S01E01.mkv")["status"], "skipped");

    let done = f.apply(&run).await;
    assert_eq!(done["state"], "done", "{done}");
    assert_eq!(done["counts"]["failed"], 0, "{done}");
    let season = root.join(&show).join("Season 01");
    assert_eq!(
        std::fs::read_to_string(season.join(format!("{show} - S01E01 - Pilot.mkv"))).unwrap(),
        "one"
    );
    assert_eq!(
        std::fs::read_to_string(season.join(format!("{show} - S01E01 - Pilot.en.srt"))).unwrap(),
        "subs"
    );
    assert!(
        !root.join("Breaking Bad").join("Season 1").exists(),
        "the emptied season folder is removed"
    );
    assert_eq!(
        std::fs::read_to_string(root.join("Unknown Show/S01E01.mkv")).unwrap(),
        "who",
        "unidentified files stay"
    );
    // Same item, still watched, at its new path.
    let (path, item): (String, i64) =
        sqlx::query_as("SELECT path, item_id FROM media_files WHERE item_id = ?")
            .bind(episode2.0)
            .fetch_one(&f.state.db)
            .await
            .unwrap();
    assert!(path.contains("Season 01/Breaking Bad - S01E02"), "{path}");
    let (_, item_view) = f
        .send(Method::GET, &format!("/api/v1/items/{item}"), None)
        .await;
    assert_eq!(item_view["watched"], true, "{item_view}");

    // Undo: previewed, then applied, puts every file back.
    let (status, undo) = f
        .send(
            Method::POST,
            &format!("/api/v1/organize/{}/undo", run["id"]),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{undo}");
    assert_eq!(undo["undo_of"], run["id"]);
    assert_eq!(undo["counts"]["moves"], done["counts"]["done"]);
    let undone = f.apply(&undo).await;
    assert_eq!(undone["counts"]["failed"], 0, "{undone}");
    assert_eq!(snapshot(root), before, "everything is back");

    let (_, runs) = f
        .send(
            Method::GET,
            &format!("/api/v1/libraries/{shows}/organize"),
            None,
        )
        .await;
    assert_eq!(runs.as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn changed_files_and_taken_names_are_skipped_at_apply() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    let root = media.path();
    let movies = f
        .library(
            "movies",
            root,
            &[
                ("Dune.2021.2160p.BluRay.mkv", "dune"),
                ("heat.1995.1080p.mkv", "heat"),
                ("Alien (1979)/Alien (1979).mkv", "alien"),
                ("Alien (1979)/poster.jpg", "poster"),
            ],
        )
        .await;
    let (_, _) = f
        .send(
            Method::PATCH,
            &format!("/api/v1/libraries/{movies}"),
            Some(
                json!({ "movie_template": "{title}[ ({year})]/{title}[ ({year})][ - {quality}]" }),
            ),
        )
        .await;
    let run = f.preview(movies).await;
    let dune = entry(&run, "Dune.2021.2160p.BluRay.mkv");
    assert_eq!(dune["status"], "move", "{run}");
    let dune_to = dune["to"].as_str().unwrap().to_owned();
    let heat_to = entry(&run, "heat.1995.1080p.mkv")["to"]
        .as_str()
        .unwrap()
        .to_owned();
    // Already named by the layout: nothing to do, and its folder files stay.
    let alien = entry(&run, "Alien (1979)/Alien (1979).mkv");
    assert!(
        ["in_place", "move"].contains(&alien["status"].as_str().unwrap()),
        "{alien}"
    );

    // Between the preview and apply: Dune changes, and something takes Heat's name.
    std::fs::write(root.join("Dune.2021.2160p.BluRay.mkv"), "dune, edited").unwrap();
    std::fs::create_dir_all(root.join(&heat_to).parent().unwrap()).unwrap();
    std::fs::write(root.join(&heat_to), "someone else's").unwrap();

    let done = f.apply(&run).await;
    let dune = entry(&done, "Dune.2021.2160p.BluRay.mkv");
    assert_eq!(dune["status"], "skipped", "{done}");
    assert_eq!(dune["reason"], "changed since the preview");
    let heat = entry(&done, "heat.1995.1080p.mkv");
    assert_eq!(heat["status"], "skipped");
    assert_eq!(
        std::fs::read_to_string(root.join("Dune.2021.2160p.BluRay.mkv")).unwrap(),
        "dune, edited"
    );
    assert!(!root.join(dune_to).exists());
    assert_eq!(
        std::fs::read_to_string(root.join(&heat_to)).unwrap(),
        "someone else's",
        "never overwritten"
    );
    assert_eq!(
        std::fs::read_to_string(root.join("heat.1995.1080p.mkv")).unwrap(),
        "heat"
    );
    assert_eq!(
        std::fs::read_to_string(root.join("Alien (1979)/poster.jpg")).unwrap(),
        "poster"
    );

    // A run is applied once; music libraries aren't organized.
    let (status, _) = f
        .send(
            Method::POST,
            &format!("/api/v1/organize/{}/apply", run["id"]),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let music = tempfile::tempdir().unwrap();
    let library = create_library(&f.app, &f.token, "music", music.path()).await;
    let response = call(
        &f.app,
        Method::POST,
        &format!("/api/v1/libraries/{}/organize", library["id"]),
        Some(&f.token),
        None,
    )
    .await;
    assert_eq!(
        response.status(),
        StatusCode::BAD_REQUEST,
        "{}",
        json(response).await
    );
}

#[tokio::test]
async fn files_follow_their_own_video_and_stay_with_one_that_stays() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    let root = media.path();
    let movies = f
        .library(
            "movies",
            root,
            &[
                // Two films side by side, the name of one starting the other's.
                ("Alien.mkv", "alien"),
                ("Alien - English.srt", "alien subs"),
                ("Alien-trailer.mp4", "alien trailer"),
                ("Alien.Resurrection.mkv", "resurrection"),
                ("Alien.Resurrection.en.srt", "resurrection subs"),
                ("old heat/heat.1995.mkv", "heat"),
                ("old heat/heat.1995.en.srt", "heat subs"),
                ("old heat/poster.jpg", "heat poster"),
            ],
        )
        .await;
    f.send(
        Method::PATCH,
        &format!("/api/v1/libraries/{movies}"),
        Some(json!({ "movie_template": "{title}[ ({year})]/{title}[ ({year})]" })),
    )
    .await;
    let before = snapshot(root);
    let run = f.preview(movies).await;
    for (from, to) in [
        ("Alien - English.srt", "Alien/Alien - English.srt"),
        ("Alien-trailer.mp4", "Alien/Alien-trailer.mp4"),
        (
            "Alien.Resurrection.en.srt",
            "Alien Resurrection/Alien Resurrection.en.srt",
        ),
    ] {
        assert_eq!(entry(&run, from)["to"], to, "{run}");
    }
    let all = run["entries"].as_array().unwrap();
    assert_eq!(all.len(), 8, "each file once: {run}");

    // Someone puts a file where Heat would go: Heat stays, with everything that goes with it.
    std::fs::create_dir_all(root.join("heat (1995)")).unwrap();
    std::fs::write(root.join("heat (1995)/heat (1995).mkv"), "another heat").unwrap();
    let done = f.apply(&run).await;
    for from in ["old heat/heat.1995.en.srt", "old heat/poster.jpg"] {
        assert_eq!(entry(&done, from)["status"], "skipped", "{done}");
        assert_eq!(entry(&done, from)["reason"], "its video stays here");
        assert!(root.join(from).exists());
    }
    assert!(root.join("old heat/heat.1995.mkv").exists());
    assert_eq!(done["counts"]["done"], 5, "{done}");

    // Undone: as before, with the file someone added.
    let (_, undo) = f
        .send(
            Method::POST,
            &format!("/api/v1/organize/{}/undo", run["id"]),
            None,
        )
        .await;
    f.apply(&undo).await;
    let mut expected = before;
    expected.push(("heat (1995)/heat (1995).mkv".into(), "another heat".into()));
    expected.sort();
    assert_eq!(snapshot(root), expected);
}

#[tokio::test]
async fn a_run_interrupted_by_a_restart_continues() {
    let f = fixture().await;
    let media = tempfile::tempdir().unwrap();
    let root = media.path();
    let movies = f
        .library(
            "movies",
            root,
            &[("Dune.2021.mkv", "dune"), ("Heat.1995.mkv", "heat")],
        )
        .await;
    let run = f.preview(movies).await;
    let dune_to = entry(&run, "Dune.2021.mkv")["to"]
        .as_str()
        .unwrap()
        .to_owned();
    // The server stopped after moving Dune, before recording it.
    std::fs::create_dir_all(root.join(&dune_to).parent().unwrap()).unwrap();
    std::fs::rename(root.join("Dune.2021.mkv"), root.join(&dune_to)).unwrap();
    sqlx::query("UPDATE organize_runs SET state = 'applying' WHERE id = ?")
        .bind(run["id"].as_i64())
        .execute(&f.state.db)
        .await
        .unwrap();

    lithium_server::library::organize::resume(&f.state)
        .await
        .unwrap();
    let mut finished = Value::Null;
    for _ in 0..200 {
        let (_, now) = f
            .send(
                Method::GET,
                &format!("/api/v1/organize/{}", run["id"]),
                None,
            )
            .await;
        if now["state"] == "done" {
            finished = now;
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(25)).await;
    }
    assert_eq!(finished["counts"]["done"], 2, "{finished}");
    let recorded: Vec<String> = sqlx::query_scalar("SELECT path FROM media_files ORDER BY path")
        .fetch_all(&f.state.db)
        .await
        .unwrap();
    assert!(
        recorded.iter().any(|p| p.ends_with(&dune_to)),
        "{recorded:?}"
    );
    assert!(!root.join("Heat.1995.mkv").exists());
}
