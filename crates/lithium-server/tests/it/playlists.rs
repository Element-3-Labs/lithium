use crate::common;

use axum::Router;
use axum::http::{Method, StatusCode};
use common::{call, create_library, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};

async fn send(
    app: &Router,
    method: Method,
    uri: &str,
    token: &str,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let response = call(app, method, uri, Some(token), body).await;
    let status = response.status();
    let body = if status == StatusCode::NO_CONTENT {
        Value::Null
    } else {
        json(response).await
    };
    (status, body)
}

fn titles(entries: &Value) -> Vec<&str> {
    entries
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["title"].as_str().unwrap())
        .collect()
}

/// Media on disk for a music and a movie library.
fn media(files: &[&str]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    for file in files {
        let path = dir.path().join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, "").unwrap();
    }
    dir
}

#[tokio::test]
async fn playlists_are_shared_by_role_and_limited_by_kind() {
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let music = media(&[
        "Bea/Early (2001)/01 - Yankee.mp3",
        "Bea/Early (2001)/02 - Zulu.mp3",
        "Abe/Only (2010)/01 - Alpha.mp3",
    ]);
    let movies = media(&["Heat (1995)/Heat (1995).mkv"]);
    let music_library = create_library(&app, &owner, "music", music.path()).await["id"]
        .as_i64()
        .unwrap();
    let movie_library = create_library(&app, &owner, "movies", movies.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(music_library).await;
    state.scanner.wait_idle(movie_library).await;
    let (_, songs) = send(
        &app,
        Method::GET,
        &format!("/api/v1/libraries/{music_library}/playable"),
        &owner,
        None,
    )
    .await;
    let album = songs[1]["album_id"].as_i64().unwrap(); // Early: Yankee, Zulu
    let alpha = songs[0]["id"].as_i64().unwrap();
    let (_, page) = send(
        &app,
        Method::GET,
        &format!("/api/v1/libraries/{movie_library}/items"),
        &owner,
        None,
    )
    .await;
    let heat = page["items"][0]["id"].as_i64().unwrap();

    // A music-only playlist: an album adds its tracks once; a movie is refused.
    let (status, created) = send(
        &app,
        Method::POST,
        "/api/v1/playlists",
        &owner,
        Some(json!({ "name": " Road trip ", "allowed_kinds": ["music"] })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(created["name"], "Road trip");
    assert_eq!(created["role"], "owner");
    let id = created["id"].as_i64().unwrap();
    let items = format!("/api/v1/playlists/{id}/items");
    let (_, added) = send(
        &app,
        Method::POST,
        &items,
        &owner,
        Some(json!({ "item_ids": [album] })),
    )
    .await;
    assert_eq!(added, json!({ "added": 2, "already": 0 }));
    let (_, again) = send(
        &app,
        Method::POST,
        &items,
        &owner,
        Some(json!({ "item_ids": [album] })),
    )
    .await;
    assert_eq!(again, json!({ "added": 0, "already": 2 }));
    let (status, _) = send(
        &app,
        Method::POST,
        &items,
        &owner,
        Some(json!({ "item_ids": [heat] })),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    let (status, _) = send(
        &app,
        Method::POST,
        "/api/v1/playlists",
        &owner,
        Some(json!({ "name": "x", "allowed_kinds": ["games"] })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    // Someone it isn't shared with can't tell it exists.
    let (rita_id, rita) = create_user(&app, &owner, "rita", "user").await;
    send(
        &app,
        Method::PUT,
        &format!("/api/v1/users/{rita_id}/libraries"),
        &owner,
        Some(json!({ "library_ids": [music_library, movie_library] })),
    )
    .await;
    let playlist = format!("/api/v1/playlists/{id}");
    assert_eq!(
        send(&app, Method::GET, &playlist, &rita, None).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        send(
            &app,
            Method::POST,
            &items,
            &rita,
            Some(json!({ "item_ids": [alpha] }))
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );

    // View plays; Add adds (and the owner sees who added what, as new); Edit removes and reorders.
    let members = format!("/api/v1/playlists/{id}/members");
    let (_, candidates) = send(
        &app,
        Method::GET,
        &format!("/api/v1/playlists/{id}/candidates"),
        &owner,
        None,
    )
    .await;
    assert!(
        candidates
            .as_array()
            .unwrap()
            .iter()
            .any(|c| c["user_id"] == rita_id)
    );
    assert_eq!(
        send(
            &app,
            Method::PUT,
            &members,
            &owner,
            Some(json!({ "user_id": rita_id, "role": "view" }))
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );
    let (status, seen) = send(&app, Method::GET, &playlist, &rita, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(titles(&seen["entries"]), ["Yankee", "Zulu"]);
    assert_eq!(seen["role"], "view");
    assert_eq!(
        send(
            &app,
            Method::POST,
            &items,
            &rita,
            Some(json!({ "item_ids": [alpha] }))
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    send(
        &app,
        Method::PUT,
        &members,
        &owner,
        Some(json!({ "user_id": rita_id, "role": "add" })),
    )
    .await;
    assert_eq!(
        send(
            &app,
            Method::POST,
            &items,
            &rita,
            Some(json!({ "item_ids": [alpha] }))
        )
        .await
        .0,
        StatusCode::OK
    );
    let (_, mine) = send(&app, Method::GET, &playlist, &owner, None).await;
    assert_eq!(mine["unseen"], 1);
    assert_eq!(mine["entries"][2]["added_by_name"], "rita");
    let (_, after) = send(
        &app,
        Method::PATCH,
        &format!("/api/v1/playlists/{id}/me"),
        &owner,
        Some(json!({ "seen": true })),
    )
    .await;
    assert_eq!(after["unseen"], 0);
    let entry_ids: Vec<i64> = mine["entries"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["entry_id"].as_i64().unwrap())
        .collect();
    let order = format!("/api/v1/playlists/{id}/order");
    let reversed: Vec<i64> = entry_ids.iter().rev().copied().collect();
    assert_eq!(
        send(
            &app,
            Method::PUT,
            &order,
            &rita,
            Some(json!({ "entry_ids": reversed }))
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        send(
            &app,
            Method::DELETE,
            &items,
            &rita,
            Some(json!({ "entry_ids": [entry_ids[0]] }))
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    send(
        &app,
        Method::PUT,
        &members,
        &owner,
        Some(json!({ "user_id": rita_id, "role": "edit" })),
    )
    .await;
    assert_eq!(
        send(
            &app,
            Method::PUT,
            &order,
            &rita,
            Some(json!({ "entry_ids": reversed }))
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        send(
            &app,
            Method::PUT,
            &order,
            &rita,
            Some(json!({ "entry_ids": [entry_ids[0]] }))
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );
    let (_, played) = send(
        &app,
        Method::GET,
        &format!("/api/v1/playlists/{id}/playable"),
        &rita,
        None,
    )
    .await;
    assert_eq!(titles(&played), ["Alpha", "Zulu", "Yankee"]);
    assert_eq!(
        send(
            &app,
            Method::DELETE,
            &items,
            &rita,
            Some(json!({ "entry_ids": [entry_ids[0]] }))
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );
    // Edit doesn't share or rename; the owner's role can't change, and the owner can't leave.
    assert_eq!(
        send(
            &app,
            Method::PUT,
            &members,
            &rita,
            Some(json!({ "user_id": rita_id, "role": "manage" }))
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        send(
            &app,
            Method::PATCH,
            &playlist,
            &rita,
            Some(json!({ "name": "Mine" }))
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    let (owner_id, _) = (created["owner_id"].as_i64().unwrap(), ());
    assert_eq!(
        send(
            &app,
            Method::PUT,
            &members,
            &owner,
            Some(json!({ "user_id": owner_id, "role": "view" }))
        )
        .await
        .0,
        StatusCode::CONFLICT
    );
    assert_eq!(
        send(
            &app,
            Method::DELETE,
            &format!("{members}/{owner_id}"),
            &owner,
            None
        )
        .await
        .0,
        StatusCode::CONFLICT
    );
    // Manage renames but can't change the kinds, which are the owner's.
    send(
        &app,
        Method::PUT,
        &members,
        &owner,
        Some(json!({ "user_id": rita_id, "role": "manage" })),
    )
    .await;
    assert_eq!(
        send(
            &app,
            Method::PATCH,
            &playlist,
            &rita,
            Some(json!({ "name": "Ours" }))
        )
        .await
        .0,
        StatusCode::OK
    );
    assert_eq!(
        send(
            &app,
            Method::PATCH,
            &playlist,
            &rita,
            Some(json!({ "any_kind": true }))
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        send(&app, Method::DELETE, &playlist, &rita, None).await.0,
        StatusCode::FORBIDDEN
    );

    // Shared with someone who can't see the music library: the entries are hidden from them.
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    send(
        &app,
        Method::PUT,
        &format!("/api/v1/users/{sam_id}/libraries"),
        &owner,
        Some(json!({ "library_ids": [movie_library] })),
    )
    .await;
    send(
        &app,
        Method::PUT,
        &members,
        &owner,
        Some(json!({ "user_id": sam_id, "role": "view" })),
    )
    .await;
    let (_, hidden) = send(&app, Method::GET, &playlist, &sam, None).await;
    assert_eq!(hidden["entries"], json!([]));
    assert_eq!(hidden["item_count"], 0);

    // Leaving, then it's gone for them; the owner deletes it.
    assert_eq!(
        send(
            &app,
            Method::DELETE,
            &format!("{members}/{rita_id}"),
            &rita,
            None
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        send(&app, Method::GET, &playlist, &rita, None).await.0,
        StatusCode::NOT_FOUND
    );
    let (_, listed) = send(&app, Method::GET, "/api/v1/playlists", &owner, None).await;
    assert_eq!(listed.as_array().unwrap().len(), 1);
    assert_eq!(
        send(&app, Method::DELETE, &playlist, &owner, None).await.0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        send(&app, Method::GET, &playlist, &owner, None).await.0,
        StatusCode::NOT_FOUND
    );
}

#[tokio::test]
async fn favorites_and_later_are_built_in_and_later_empties_itself() {
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let movies = media(&[
        "Heat (1995)/Heat (1995).mkv",
        "Ronin (1998)/Ronin (1998).mkv",
    ]);
    let library = create_library(&app, &owner, "movies", movies.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let (_, page) = send(
        &app,
        Method::GET,
        &format!("/api/v1/libraries/{library}/items"),
        &owner,
        None,
    )
    .await;
    let heat = page["items"][0]["id"].as_i64().unwrap();
    let ronin = page["items"][1]["id"].as_i64().unwrap();

    // Made the first time it's asked for, the same one after.
    let (status, later) = send(
        &app,
        Method::GET,
        "/api/v1/playlists/builtin/later",
        &owner,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(later["kind"], "later");
    let id = later["id"].as_i64().unwrap();
    let (_, again) = send(
        &app,
        Method::GET,
        "/api/v1/playlists/builtin/later",
        &owner,
        None,
    )
    .await;
    assert_eq!(again["id"], id);
    assert_eq!(
        send(
            &app,
            Method::GET,
            "/api/v1/playlists/builtin/other",
            &owner,
            None
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    let (_, favorites) = send(
        &app,
        Method::GET,
        "/api/v1/playlists/builtin/favorites",
        &owner,
        None,
    )
    .await;
    let (_, listed) = send(&app, Method::GET, "/api/v1/playlists", &owner, None).await;
    assert_eq!(listed[0]["id"], favorites["id"]);
    assert_eq!(listed[1]["id"], id);

    // Never shared, renamed or deleted.
    let (sam_id, _) = create_user(&app, &owner, "sam", "user").await;
    let playlist = format!("/api/v1/playlists/{id}");
    assert_eq!(
        send(
            &app,
            Method::PUT,
            &format!("{playlist}/members"),
            &owner,
            Some(json!({ "user_id": sam_id, "role": "view" }))
        )
        .await
        .0,
        StatusCode::CONFLICT
    );
    assert_eq!(
        send(
            &app,
            Method::PATCH,
            &playlist,
            &owner,
            Some(json!({ "name": "Soon" }))
        )
        .await
        .0,
        StatusCode::CONFLICT
    );
    assert_eq!(
        send(&app, Method::DELETE, &playlist, &owner, None).await.0,
        StatusCode::CONFLICT
    );

    // Finished, a title leaves Later; marked watched too.
    send(
        &app,
        Method::POST,
        &format!("{playlist}/items"),
        &owner,
        Some(json!({ "item_ids": [heat, ronin] })),
    )
    .await;
    let progress = |item: i64, position: f64| {
        let app = app.clone();
        let owner = owner.clone();
        async move {
            send(
                &app,
                Method::PUT,
                &format!("/api/v1/items/{item}/progress"),
                &owner,
                Some(json!({ "position": position, "duration": 100.0 })),
            )
            .await
            .0
        }
    };
    assert_eq!(progress(heat, 30.0).await, StatusCode::OK);
    let (_, halfway) = send(
        &app,
        Method::GET,
        "/api/v1/playlists/builtin/later",
        &owner,
        None,
    )
    .await;
    assert_eq!(halfway["entries"].as_array().unwrap().len(), 2);
    progress(heat, 95.0).await;
    let (_, done) = send(
        &app,
        Method::GET,
        "/api/v1/playlists/builtin/later",
        &owner,
        None,
    )
    .await;
    assert_eq!(
        done["entries"],
        json!([{ "item_id": ronin, "entry_id": done["entries"][0]["entry_id"] }])
    );
    send(
        &app,
        Method::PUT,
        &format!("/api/v1/items/{ronin}/watched"),
        &owner,
        None,
    )
    .await;
    let (_, empty) = send(
        &app,
        Method::GET,
        "/api/v1/playlists/builtin/later",
        &owner,
        None,
    )
    .await;
    assert_eq!(empty["entries"], json!([]));

    // Unless they keep finished titles there.
    send(
        &app,
        Method::PATCH,
        "/api/v1/me",
        &owner,
        Some(json!({ "keep_finished_in_later": true })),
    )
    .await;
    send(
        &app,
        Method::POST,
        &format!("{playlist}/items"),
        &owner,
        Some(json!({ "item_ids": [heat] })),
    )
    .await;
    progress(heat, 99.0).await;
    let (_, kept) = send(
        &app,
        Method::GET,
        "/api/v1/playlists/builtin/later",
        &owner,
        None,
    )
    .await;
    assert_eq!(kept["entries"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn smart_playlists_fill_themselves_from_rules() {
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let movies = media(&[
        "Heat (1995)/Heat (1995).mkv",
        "Ronin (1998)/Ronin (1998).mkv",
        "Alien (1979)/Alien (1979).mkv",
    ]);
    let library = create_library(&app, &owner, "movies", movies.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let id_of = |title: &'static str| {
        let state = state.clone();
        async move {
            sqlx::query_scalar::<_, i64>("SELECT id FROM items WHERE title = ?")
                .bind(title)
                .fetch_one(&state.db)
                .await
                .unwrap()
        }
    };
    let heat = id_of("Heat").await;
    sqlx::query(r#"UPDATE items SET genres = '["Crime"]', scores = '[{"source":"tmdb","value":8.2,"max":10}]' WHERE id = ?"#)
        .bind(heat)
        .execute(&state.db)
        .await
        .unwrap();

    let preview = |rules: Value| {
        let app = app.clone();
        let owner = owner.clone();
        async move {
            send(
                &app,
                Method::POST,
                "/api/v1/playlists/smart/preview",
                &owner,
                Some(rules),
            )
            .await
        }
    };
    let titles_of = |body: &Value| {
        body["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|i| i["title"].as_str().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    let (_, all) = preview(json!({ "kinds": ["movie"], "sort": "title" })).await;
    assert_eq!(titles_of(&all), ["Alien", "Heat", "Ronin"]);
    assert_eq!(all["count"], 3);
    assert_eq!(
        titles_of(
            &preview(json!({ "kinds": ["movie"], "year_from": 1990, "year_to": 1996 }))
                .await
                .1
        ),
        ["Heat"]
    );
    assert_eq!(
        titles_of(
            &preview(json!({ "kinds": ["movie"], "genres": ["Crime"] }))
                .await
                .1
        ),
        ["Heat"]
    );
    assert_eq!(
        titles_of(
            &preview(json!({ "kinds": ["movie"], "min_rating": 8 }))
                .await
                .1
        ),
        ["Heat"]
    );
    assert_eq!(
        titles_of(
            &preview(json!({ "kinds": ["movie"], "sort": "year", "limit": 1 }))
                .await
                .1
        ),
        ["Ronin"]
    );
    assert_eq!(
        titles_of(&preview(json!({ "kinds": ["music"] })).await.1),
        Vec::<String>::new()
    );
    // A value is only ever a value.
    assert_eq!(
        preview(json!({ "kinds": ["movie"], "genres": ["x') OR 1=1 --"] }))
            .await
            .1["count"],
        0
    );
    for bad in [
        json!({ "kinds": [] }),
        json!({ "kinds": ["movie"], "sort": "best" }),
        json!({ "kinds": ["movie"], "limit": 0 }),
        json!({ "kinds": ["movie"], "year_from": 2000, "year_to": 1990 }),
    ] {
        assert_eq!(preview(bad).await.0, StatusCode::BAD_REQUEST);
    }

    // A smart playlist: unwatched movies, newest first; watching one takes it out.
    let (status, created) = send(&app, Method::POST, "/api/v1/playlists", &owner, Some(json!({ "name": "To watch", "rules": { "kinds": ["movie"], "unwatched": true, "sort": "title" } }))).await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(created["kind"], "smart");
    assert_eq!(created["item_count"], 3);
    let id = created["id"].as_i64().unwrap();
    let playlist = format!("/api/v1/playlists/{id}");
    send(
        &app,
        Method::PUT,
        &format!("/api/v1/items/{heat}/watched"),
        &owner,
        None,
    )
    .await;
    let (_, got) = send(&app, Method::GET, &playlist, &owner, None).await;
    assert_eq!(titles(&got["entries"]), ["Alien", "Ronin"]);
    let (_, played) = send(
        &app,
        Method::GET,
        &format!("{playlist}/playable"),
        &owner,
        None,
    )
    .await;
    assert_eq!(titles(&played), ["Alien", "Ronin"]);
    assert_eq!(
        send(
            &app,
            Method::POST,
            &format!("{playlist}/items"),
            &owner,
            Some(json!({ "item_ids": [heat] }))
        )
        .await
        .0,
        StatusCode::CONFLICT
    );
    assert_eq!(
        send(
            &app,
            Method::PUT,
            &format!("{playlist}/order"),
            &owner,
            Some(json!({ "entry_ids": [] }))
        )
        .await
        .0,
        StatusCode::CONFLICT
    );

    // Editors change the rules, not the name; someone without the library sees nothing.
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    send(
        &app,
        Method::PUT,
        &format!("{playlist}/members"),
        &owner,
        Some(json!({ "user_id": sam_id, "role": "edit" })),
    )
    .await;
    let (_, hidden) = send(&app, Method::GET, &playlist, &sam, None).await;
    assert_eq!(hidden["entries"], json!([]));
    assert_eq!(hidden["item_count"], 0);
    let (status, _) = send(
        &app,
        Method::PATCH,
        &playlist,
        &sam,
        Some(json!({ "rules": { "kinds": ["movie"], "year_from": 1997 } })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        send(
            &app,
            Method::PATCH,
            &playlist,
            &sam,
            Some(json!({ "name": "Mine" }))
        )
        .await
        .0,
        StatusCode::FORBIDDEN
    );
    let (_, narrowed) = send(&app, Method::GET, &playlist, &owner, None).await;
    assert_eq!(titles(&narrowed["entries"]), ["Ronin"]);
}

#[tokio::test]
async fn playlists_shown_on_home_come_with_their_first_titles() {
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let movies = media(&[
        "Heat (1995)/Heat (1995).mkv",
        "Ronin (1998)/Ronin (1998).mkv",
        "Alien (1979)/Alien (1979).mkv",
    ]);
    let library = create_library(&app, &owner, "movies", movies.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let (_, page) = send(
        &app,
        Method::GET,
        &format!("/api/v1/libraries/{library}/items"),
        &owner,
        None,
    )
    .await;
    let ids: Vec<i64> = page["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["id"].as_i64().unwrap())
        .collect();

    let (_, list) = send(
        &app,
        Method::POST,
        "/api/v1/playlists",
        &owner,
        Some(json!({ "name": "Weekend" })),
    )
    .await;
    let list = list["id"].as_i64().unwrap();
    send(
        &app,
        Method::POST,
        &format!("/api/v1/playlists/{list}/items"),
        &owner,
        Some(json!({ "item_ids": ids })),
    )
    .await;
    let (_, smart) = send(
        &app,
        Method::POST,
        "/api/v1/playlists",
        &owner,
        Some(json!({ "name": "All films", "rules": { "kinds": ["movie"], "sort": "title" } })),
    )
    .await;
    let smart = smart["id"].as_i64().unwrap();
    send(
        &app,
        Method::POST,
        "/api/v1/playlists",
        &owner,
        Some(json!({ "name": "Empty" })),
    )
    .await;

    // Nothing until someone puts it on their Home.
    let (_, home) = send(
        &app,
        Method::GET,
        "/api/v1/home?sections=playlists",
        &owner,
        None,
    )
    .await;
    assert_eq!(home["playlists"], json!([]));
    for id in [list, smart] {
        send(
            &app,
            Method::PATCH,
            &format!("/api/v1/playlists/{id}/me"),
            &owner,
            Some(json!({ "on_home": true })),
        )
        .await;
    }
    let (_, home) = send(
        &app,
        Method::GET,
        "/api/v1/home?sections=playlists&limit=2",
        &owner,
        None,
    )
    .await;
    let rows = home["playlists"].as_array().unwrap();
    assert_eq!(
        rows.iter()
            .map(|r| r["name"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["All films", "Weekend"]
    );
    assert_eq!(titles(&rows[0]["items"]), ["Alien", "Heat"]);
    assert_eq!(rows[1]["items"].as_array().unwrap().len(), 2);
    let (_, next) = send(
        &app,
        Method::GET,
        "/api/v1/home?sections=playlists&limit=2&offset=2",
        &owner,
        None,
    )
    .await;
    assert_eq!(titles(&next["playlists"][0]["items"]), ["Ronin"]);
    // Only the caller's own Home: someone else doesn't get it.
    let (_, sam) = create_user(&app, &owner, "sam", "user").await;
    let (_, theirs) = send(
        &app,
        Method::GET,
        "/api/v1/home?sections=playlists",
        &sam,
        None,
    )
    .await;
    assert_eq!(theirs["playlists"], json!([]));
}
