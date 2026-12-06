//! Languages of streaming libraries: an indexer's default and kept languages, a library's
//! languages, and each person's choice among them.

use crate::common;
use crate::streaming::{create, providers, torznab};

use axum::http::{Method, StatusCode};
use common::{call, json, setup_owner};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};

#[tokio::test]
async fn an_indexer_and_each_person_choose_the_languages_seen() {
    let data = tempfile::tempdir().unwrap();
    let state = AppState::open_with(data.path(), providers().await)
        .await
        .unwrap();
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let send = |method: Method, uri: String, body: Option<Value>| {
        let (app, owner) = (app.clone(), owner.clone());
        async move {
            let response = call(&app, method, &uri, Some(&owner), body).await;
            (response.status(), json(response).await)
        }
    };
    send(
        Method::PUT,
        "/api/v1/settings/metadata".into(),
        Some(json!({ "tmdb_api_key": "test-key" })),
    )
    .await;
    // A French tracker: its untagged release is French.
    let feed = torznab(&["The.Matrix.1999.1080p.BluRay.x264-GRP"]).await;
    let (status, indexer) = send(
        Method::POST,
        "/api/v1/indexers".into(),
        Some(json!({ "name": "Feed", "kind": "torznab", "url": feed, "default_language": "FRE" })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(indexer["default_language"], "fre");
    assert_eq!(
        send(
            Method::PATCH,
            format!("/api/v1/indexers/{}", indexer["id"]),
            Some(json!({ "languages": ["french"] }))
        )
        .await
        .0,
        StatusCode::BAD_REQUEST
    );

    let (_, movies) = create(
        &app,
        &owner,
        json!({ "name": "Movies", "kind": "movies", "source": "indexers", "catalog_lists": false,
                "catalog_rss": false, "languages": ["fre", "eng"] }),
    )
    .await;
    assert_eq!(movies["languages"], json!(["fre", "eng"]));
    send(
        Method::POST,
        format!("/api/v1/libraries/{}/titles", movies["id"]),
        Some(json!({ "provider": "tmdb", "id": "603" })),
    )
    .await;
    state.metadata.wait_idle().await;
    state.availability.request(&state);
    state.availability.wait_idle().await;
    let languages = || async {
        sqlx::query_as::<_, (String, String)>("SELECT state, languages FROM availability")
            .fetch_one(&state.db)
            .await
            .unwrap()
    };
    assert_eq!(languages().await, ("available".into(), r#"["fre"]"#.into()));

    let listed = || {
        send(
            Method::GET,
            format!("/api/v1/libraries/{}/items", movies["id"]),
            None,
        )
    };
    let choose = |languages: Value| {
        send(
            Method::PUT,
            format!("/api/v1/libraries/{}/languages", movies["id"]),
            Some(json!({ "languages": languages })),
        )
    };
    // No language of their own: they see all the library's.
    let (_, mine) = send(
        Method::GET,
        format!("/api/v1/libraries/{}/languages", movies["id"]),
        None,
    )
    .await;
    assert_eq!(
        mine,
        json!({ "offered": ["fre", "eng"], "chosen": ["fre", "eng"], "own_choice": false })
    );
    assert_eq!(listed().await.1["total"], 1);
    // English only: the French-only title is gone; French: back.
    assert_eq!(choose(json!(["eng"])).await.1["chosen"], json!(["eng"]));
    assert_eq!(listed().await.1["total"], 0);
    choose(json!(["fre"])).await;
    assert_eq!(listed().await.1["total"], 1);
    // Only what the library offers.
    assert_eq!(choose(json!(["ita"])).await.0, StatusCode::BAD_REQUEST);
    // Their own audio language picks by default once the choice is cleared.
    send(
        Method::PATCH,
        "/api/v1/me".into(),
        Some(json!({ "audio_language": "eng" })),
    )
    .await;
    let (_, mine) = choose(json!([])).await;
    assert_eq!(
        (mine["chosen"].clone(), mine["own_choice"].clone()),
        (json!(["eng"]), json!(false))
    );
    assert_eq!(listed().await.1["total"], 0);

    // The indexer no longer counts untagged releases as French, and keeps only French: nothing.
    send(
        Method::PATCH,
        format!("/api/v1/indexers/{}", indexer["id"]),
        Some(json!({ "default_language": "", "languages": ["fre"] })),
    )
    .await;
    state.availability.request(&state);
    state.availability.wait_idle().await;
    assert_eq!(languages().await.0, "unavailable");
}
