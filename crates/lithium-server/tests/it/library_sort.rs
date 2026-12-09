use crate::common;

use std::path::Path;

use axum::Router;
use axum::http::{Method, StatusCode};
use common::{call, create_library, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};
use sqlx::SqlitePool;

fn touch(root: &Path, files: &[&str]) {
    for file in files {
        let path = root.join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"x").unwrap();
    }
}

async fn set(db: &SqlitePool, sql: &str) {
    sqlx::query(sqlx::AssertSqlSafe(sql))
        .execute(db)
        .await
        .unwrap();
}

async fn id(db: &SqlitePool, title: &str) -> i64 {
    sqlx::query_scalar("SELECT id FROM items WHERE title = ?")
        .bind(title)
        .fetch_one(db)
        .await
        .unwrap()
}

/// Titles of a library listing with `query` (after `?`).
async fn list(app: &Router, token: &str, library: i64, query: &str) -> (Vec<String>, i64) {
    let uri = format!("/api/v1/libraries/{library}/items?{query}");
    let page: Value = json(call(app, Method::GET, &uri, Some(token), None).await).await;
    let titles = page["items"]
        .as_array()
        .unwrap_or_else(|| panic!("{uri}: {page}"))
        .iter()
        .map(|i| i["title"].as_str().unwrap().to_owned())
        .collect();
    (titles, page["total"].as_i64().unwrap())
}

async fn progress(app: &Router, token: &str, item: i64, position: f64) {
    let body = json!({ "position": position, "duration": 1000.0 });
    let uri = format!("/api/v1/items/{item}/progress");
    let response = call(app, Method::PUT, &uri, Some(token), Some(body)).await;
    assert_eq!(response.status(), StatusCode::OK);
}

#[tokio::test]
async fn libraries_sort_and_filter() {
    let media = tempfile::tempdir().unwrap();
    let movies = media.path().join("movies");
    let shows = media.path().join("shows");
    touch(
        &movies,
        &[
            "Alpha (2001)/Alpha (2001).mkv",
            "Beta (1999)/Beta (1999).mkv",
            "Gamma (1987)/Gamma (1987).mkv",
            "Delta/Delta.mkv",
        ],
    );
    touch(
        &shows,
        &[
            "Cartoon/Season 1/Cartoon - S01E01.mkv",
            "Cartoon/Season 1/Cartoon - S01E02.mkv",
        ],
    );
    let (state, _data) = common::state().await;
    let db = &state.db;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let mut ids = Vec::new();
    for (kind, folder) in [("movies", &movies), ("shows", &shows)] {
        let library = create_library(&app, &owner, kind, folder).await;
        let library = library["id"].as_i64().unwrap();
        state.scanner.wait_idle(library).await;
        ids.push(library);
    }
    let (movies, shows) = (ids[0], ids[1]);
    // Delta has no year; Gamma has no rating; ratings are on different scales.
    set(db, "UPDATE items SET year = NULL WHERE title = 'Delta'").await;
    set(db, r#"UPDATE items SET scores = '[{"source":"tmdb","value":7.0,"max":10},{"source":"rotten_tomatoes","value":40,"max":100}]' WHERE title = 'Alpha'"#).await;
    set(db, r#"UPDATE items SET scores = '[{"source":"rotten_tomatoes","value":95,"max":100},{"source":"tmdb","value":6.0,"max":10}]' WHERE title = 'Beta'"#).await;
    set(db, r#"UPDATE items SET scores = '[{"source":"tmdb","value":5.0,"max":10}]' WHERE title = 'Delta'"#).await;
    set(
        db,
        r#"UPDATE items SET genres = '["Drama","Crime"]' WHERE title IN ('Alpha', 'Gamma')"#,
    )
    .await;
    set(
        db,
        r#"UPDATE items SET genres = '["Comedy"]' WHERE title = 'Beta'"#,
    )
    .await;

    let all = |q: &'static str| list(&app, &owner, movies, q);
    assert_eq!(all("").await.0, ["Alpha", "Beta", "Delta", "Gamma"]);
    assert_eq!(
        all("sort=title&order=desc").await.0,
        ["Gamma", "Delta", "Beta", "Alpha"]
    );
    // Newest first; no year last in both directions.
    assert_eq!(
        all("sort=year").await.0,
        ["Alpha", "Beta", "Gamma", "Delta"]
    );
    assert_eq!(
        all("sort=year&order=asc").await.0,
        ["Gamma", "Beta", "Alpha", "Delta"]
    );
    // Best score as a share of its scale: Beta 95%, Alpha 70%, Delta 50%, Gamma none.
    assert_eq!(
        all("sort=rating").await.0,
        ["Beta", "Alpha", "Delta", "Gamma"]
    );
    assert_eq!(
        all("sort=rating&order=asc").await.0,
        ["Delta", "Alpha", "Beta", "Gamma"]
    );
    // Pages follow the same order.
    assert_eq!(
        all("sort=rating&limit=1&offset=1").await,
        (vec!["Alpha".to_owned()], 4)
    );
    // One source only: TMDB puts Alpha (7.0) before Beta (6.0); no title has an IMDb score.
    assert_eq!(
        all("sort=rating&rating_source=tmdb").await.0,
        ["Alpha", "Beta", "Delta", "Gamma"]
    );
    assert_eq!(
        all("sort=rating&rating_source=imdb").await.0,
        ["Alpha", "Beta", "Delta", "Gamma"]
    );
    assert_eq!(
        all("sort=rating&rating_source=rotten_tomatoes&order=asc")
            .await
            .0,
        ["Alpha", "Beta", "Delta", "Gamma"]
    );
    // The Tomatometer alone: Beta 95%, Alpha 40%, then those without one by title.
    assert_eq!(
        all("sort=rotten_tomatoes").await.0,
        ["Beta", "Alpha", "Delta", "Gamma"]
    );
    assert_eq!(all("fresh=true").await, (vec!["Beta".to_owned()], 1));
    let uri = format!("/api/v1/libraries/{movies}/items/index?sort=rotten_tomatoes");
    let groups: Value = json(call(&app, Method::GET, &uri, Some(&owner), None).await).await;
    let labels: Vec<&str> = groups
        .as_array()
        .unwrap()
        .iter()
        .map(|g| g["label"].as_str().unwrap())
        .collect();
    assert_eq!(labels, ["90%", "40%", "Unrated"]);

    // Played: most recent first, never played last; Gamma finished.
    for (title, position) in [("Gamma", 990.0), ("Beta", 10.0)] {
        progress(&app, &owner, id(db, title).await, position).await;
    }
    // Times are stored to the second: make the order explicit.
    for (title, at) in [
        ("Gamma", "2026-01-01T10:00:00Z"),
        ("Beta", "2026-01-02T10:00:00Z"),
    ] {
        sqlx::query(
            "UPDATE user_item_state SET last_played_at = ?
             WHERE item_id = (SELECT id FROM items WHERE title = ?)",
        )
        .bind(at)
        .bind(title)
        .execute(db)
        .await
        .unwrap();
    }
    assert_eq!(
        all("sort=played").await.0,
        ["Beta", "Gamma", "Alpha", "Delta"]
    );
    assert_eq!(
        all("sort=played&order=asc").await.0,
        ["Gamma", "Beta", "Alpha", "Delta"]
    );

    // Filters, with their total.
    assert_eq!(
        all("unwatched=true").await,
        (vec!["Alpha".into(), "Beta".into(), "Delta".into()], 3)
    );
    assert_eq!(
        all("genre=Drama").await,
        (vec!["Alpha".into(), "Gamma".into()], 2)
    );
    assert_eq!(
        all("genre=Drama&unwatched=true").await,
        (vec!["Alpha".into()], 1)
    );
    let genres = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/libraries/{movies}/genres"),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(
        genres,
        json!([
            { "label": "Crime", "count": 2 },
            { "label": "Drama", "count": 2 },
            { "label": "Comedy", "count": 1 },
        ])
    );

    // A show stays unwatched until every episode is.
    let episodes: Vec<i64> =
        sqlx::query_scalar("SELECT id FROM items WHERE kind = 'episode' ORDER BY id")
            .fetch_all(db)
            .await
            .unwrap();
    progress(&app, &owner, episodes[0], 990.0).await;
    assert_eq!(
        list(&app, &owner, shows, "unwatched=true").await.0,
        ["Cartoon"]
    );
    progress(&app, &owner, episodes[1], 990.0).await;
    assert_eq!(list(&app, &owner, shows, "unwatched=true").await.1, 0);

    // The jump bar's index: groups in display order, starting where the listing has them.
    let index = |q: &'static str| {
        let app = app.clone();
        let owner = owner.clone();
        async move {
            let uri = format!("/api/v1/libraries/{movies}/items/index?{q}");
            let groups: Value = json(call(&app, Method::GET, &uri, Some(&owner), None).await).await;
            groups
                .as_array()
                .unwrap_or_else(|| panic!("{uri}: {groups}"))
                .iter()
                .map(|g| {
                    format!(
                        "{}@{}x{}",
                        g["label"].as_str().unwrap(),
                        g["offset"],
                        g["count"]
                    )
                })
                .collect::<Vec<_>>()
        }
    };
    assert_eq!(index("").await, ["A@0x1", "B@1x1", "D@2x1", "G@3x1"]);
    assert_eq!(
        index("order=desc").await,
        ["G@0x1", "D@1x1", "B@2x1", "A@3x1"]
    );
    assert_eq!(
        index("sort=year").await,
        ["2000s@0x1", "1990s@1x1", "1980s@2x1", "Unknown@3x1"]
    );
    assert_eq!(
        index("sort=rating").await,
        ["9@0x1", "7@1x1", "5@2x1", "Unrated@3x1"]
    );
    assert_eq!(index("genre=Drama").await, ["A@0x1", "G@1x1"]);
    // A title starting with a digit goes under #, first.
    set(
        db,
        "UPDATE items SET sort_title = '9 lives' WHERE title = 'Delta'",
    )
    .await;
    assert_eq!(index("").await, ["#@0x1", "A@1x1", "B@2x1", "G@3x1"]);
    assert_eq!(all("").await.0, ["Delta", "Alpha", "Beta", "Gamma"]);

    // Someone who can't see the library can't read its genres or its index.
    let (_, sam) = create_user(&app, &owner, "sam", "user").await;
    for uri in [
        format!("/api/v1/libraries/{movies}/genres"),
        format!("/api/v1/libraries/{movies}/items/index"),
    ] {
        let response = call(&app, Method::GET, &uri, Some(&sam), None).await;
        assert_eq!(response.status(), StatusCode::NOT_FOUND, "{uri}");
    }
}
