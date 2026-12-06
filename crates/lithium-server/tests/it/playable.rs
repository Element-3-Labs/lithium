use crate::common;

use axum::http::{Method, StatusCode};
use common::{call, create_library, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};

fn titles(body: &Value) -> Vec<&str> {
    body.as_array()
        .unwrap()
        .iter()
        .map(|t| t["title"].as_str().unwrap())
        .collect()
}

#[tokio::test]
async fn plays_an_artist_album_by_album_and_a_library_whole() {
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let media = tempfile::tempdir().unwrap();
    for file in [
        "Bea/Later (2005)/01 - Xray.mp3",
        "Bea/Early (2001)/02 - Zulu.mp3",
        "Bea/Early (2001)/01 - Yankee.mp3",
        "Abe/Only (2010)/01 - Alpha.mp3",
    ] {
        let path = media.path().join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, "").unwrap();
    }
    let library = create_library(&app, &owner, "music", media.path()).await["id"]
        .as_i64()
        .unwrap();
    state.scanner.wait_idle(library).await;
    let get = |uri: String, token: String| {
        let app = app.clone();
        async move {
            let response = call(&app, Method::GET, &uri, Some(&token), None).await;
            let status = response.status();
            (
                status,
                if status.is_success() {
                    json(response).await
                } else {
                    Value::Null
                },
            )
        }
    };

    let (_, whole) = get(
        format!("/api/v1/libraries/{library}/playable"),
        owner.clone(),
    )
    .await;
    assert_eq!(titles(&whole), ["Alpha", "Yankee", "Zulu", "Xray"]);
    let yankee = &whole[1];
    assert_eq!(yankee["album"], "Early");
    assert_eq!(yankee["artist"], "Bea");

    let artist = yankee["artist_id"].as_i64().unwrap();
    let (_, songs) = get(format!("/api/v1/items/{artist}/playable"), owner.clone()).await;
    assert_eq!(titles(&songs), ["Yankee", "Zulu", "Xray"]);
    let album = yankee["album_id"].as_i64().unwrap();
    let (_, tracks) = get(format!("/api/v1/items/{album}/playable"), owner.clone()).await;
    assert_eq!(titles(&tracks), ["Yankee", "Zulu"]);
    let track = yankee["id"].as_i64().unwrap();
    let (_, one) = get(format!("/api/v1/items/{track}/playable"), owner.clone()).await;
    assert_eq!(titles(&one), ["Yankee"]);

    let (_, shuffled) = get(
        format!("/api/v1/libraries/{library}/playable?shuffle=true"),
        owner.clone(),
    )
    .await;
    let mut set = titles(&shuffled);
    set.sort_unstable();
    assert_eq!(set, ["Alpha", "Xray", "Yankee", "Zulu"]);

    // Someone without access to the library sees none of it.
    let (other_id, other) = create_user(&app, &owner, "other", "user").await;
    let response = call(
        &app,
        Method::PUT,
        &format!("/api/v1/users/{other_id}/libraries"),
        Some(&owner),
        Some(json!({ "library_ids": [] })),
    )
    .await;
    assert!(response.status().is_success());
    let (status, _) = get(format!("/api/v1/items/{artist}/playable"), other.clone()).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = get(
        format!("/api/v1/libraries/{library}/playable"),
        other.clone(),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    // Another app's queue, by ids: in that order (a repeat kept), the album an artist aren't ids.
    let ids = json!({ "ids": [whole[2]["id"], track, whole[2]["id"], album] });
    async fn post(app: &axum::Router, token: &str, body: Value) -> axum::response::Response {
        call(
            app,
            Method::POST,
            "/api/v1/items/playable",
            Some(token),
            Some(body),
        )
        .await
    }
    let moved = json(post(&app, &owner, ids.clone()).await).await;
    assert_eq!(titles(&moved), ["Zulu", "Yankee", "Zulu"]);
    assert_eq!(moved[1]["album"], "Early");
    // Hidden from someone without access; an empty or huge list is refused.
    assert_eq!(json(post(&app, &other, ids).await).await, json!([]));
    assert_eq!(
        post(&app, &owner, json!({ "ids": [] })).await.status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        post(&app, &owner, json!({ "ids": vec![track; 501] }))
            .await
            .status(),
        StatusCode::BAD_REQUEST
    );
}
