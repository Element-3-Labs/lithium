use crate::common;

use axum::Router;
use axum::http::{Method, StatusCode};
use common::{PASSWORD, call, create_library, create_user, json, setup_owner};
use lithium_server::build_router;
use serde_json::{Value, json};

const H: &str = "11111111-aaaa-4aaa-8aaa-111111111111";
const OTHER: &str = "22222222-bbbb-4bbb-8bbb-222222222222";

async fn send(
    app: &Router,
    method: Method,
    uri: &str,
    token: &str,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let response = call(app, method, uri, Some(token), body).await;
    let status = response.status();
    let bytes = common::text(response).await;
    (status, serde_json::from_str(&bytes).unwrap_or(Value::Null))
}

/// Links `household` as the signed-in admin's person `uid`: the manage token.
async fn link(app: &Router, session: &str, household: &str, uid: &str) -> String {
    let (status, body) = send(
        app,
        Method::POST,
        "/api/v1/household/link",
        session,
        Some(json!({ "household_id": household, "person_uid": uid, "name": "Desktop" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    body["token"].as_str().unwrap().to_owned()
}

async fn install(app: &Router, manage: &str) -> String {
    let (status, body) = send(
        app,
        Method::POST,
        "/api/v1/household/installs",
        manage,
        Some(json!({ "name": "TV" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    body["token"].as_str().unwrap().to_owned()
}

#[tokio::test]
async fn a_household_manages_its_people_and_installs_open_them() {
    let (state, dir) = common::state().await;
    let db = state.db.clone();
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (sam_id, _) = create_user(&app, &owner, "sam", "user").await;
    let (_, user) = create_user(&app, &owner, "someone", "user").await;
    let movies = std::fs::create_dir_all(dir.path().join("m"))
        .map(|_| dir.path().join("m"))
        .unwrap();
    let music = std::fs::create_dir_all(dir.path().join("s"))
        .map(|_| dir.path().join("s"))
        .unwrap();
    let movies = create_library(&app, &owner, "movies", &movies).await["id"]
        .as_i64()
        .unwrap();
    create_library(&app, &owner, "music", &music).await;

    // Only owners and admins link a household.
    let (status, _) = send(
        &app,
        Method::POST,
        "/api/v1/household/link",
        &user,
        Some(json!({ "household_id": H, "person_uid": "user-uid-1", "name": "x" })),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let manage = link(&app, &owner, H, "owner-uid-1").await;
    let tv = install(&app, &manage).await;

    // Adopt sam (history kept: same account), create a kid with a PIN and one library.
    let (status, sam) = send(
        &app,
        Method::PUT,
        "/api/v1/household/people/sam-uid-1",
        &manage,
        Some(json!({ "display_name": "Sam", "adopt_user_id": sam_id, "library_ids": [] })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{sam}");
    let (status, kid) = send(&app, Method::PUT, "/api/v1/household/people/kid-uid-1", &manage, Some(json!({ "display_name": "Kid", "max_age": 10, "pin": "1234", "library_ids": [movies, movies], "spoken_language": "fr-FR", "content_language": "fr-CA" }))).await;
    assert_eq!(status, StatusCode::OK, "{kid}");
    let languages = || {
        sqlx::query_as::<_, (Option<String>, Option<String>)>(
            "SELECT spoken_language, content_language FROM users WHERE person_uid = 'kid-uid-1'",
        )
        .fetch_one(&db)
    };
    assert_eq!(
        languages().await.unwrap(),
        (Some("fr-FR".into()), Some("fr-CA".into()))
    );
    // Missing keeps the languages, empty clears one, a malformed one is refused.
    let (status, _) = send(&app, Method::PUT, "/api/v1/household/people/kid-uid-1", &manage, Some(json!({ "display_name": "Kid", "max_age": 10, "library_ids": [movies], "content_language": "" }))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(languages().await.unwrap(), (Some("fr-FR".into()), None));
    let (status, _) = send(
        &app,
        Method::PUT,
        "/api/v1/household/people/kid-uid-1",
        &manage,
        Some(
            json!({ "display_name": "Kid", "library_ids": [movies], "spoken_language": "french" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(kid["has_pin"], true);
    assert_eq!(kid["library_ids"], json!([movies]));
    let (status, _) = send(
        &app,
        Method::PUT,
        "/api/v1/household/people/kid-uid-2",
        &manage,
        Some(json!({ "display_name": "X", "library_ids": [9999] })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "unknown library");
    let (status, _) = send(
        &app,
        Method::PUT,
        "/api/v1/household/people/owner-uid-1",
        &manage,
        Some(json!({ "display_name": "Boss", "library_ids": [] })),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "the owner isn't managed here"
    );

    // The install lists the people, and can't manage.
    let (status, people) = send(&app, Method::GET, "/api/v1/household/people", &tv, None).await;
    assert_eq!(status, StatusCode::OK);
    let names: Vec<&str> = people
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["display_name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["Kid", "Owner", "Sam"]);
    let (status, _) = send(
        &app,
        Method::PUT,
        "/api/v1/household/people/kid-uid-1",
        &tv,
        Some(json!({ "display_name": "Kid", "library_ids": [] })),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "an install can't change access"
    );
    let (status, _) = send(
        &app,
        Method::POST,
        "/api/v1/household/installs",
        &tv,
        Some(json!({ "name": "x" })),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(
        common::me_status(&app, &tv).await,
        StatusCode::UNAUTHORIZED,
        "a household token isn't a session"
    );

    // Entering: the kid with their PIN sees one library; Sam has no PIN; the owner needs the password.
    let open = |uid: &'static str, body: Value| {
        let app = app.clone();
        let tv = tv.clone();
        async move {
            send(
                &app,
                Method::POST,
                &format!("/api/v1/household/people/{uid}/session"),
                &tv,
                Some(body),
            )
            .await
        }
    };
    assert_eq!(
        open("kid-uid-1", json!({ "pin": "0000" })).await.0,
        StatusCode::UNAUTHORIZED
    );
    let (status, session) = open("kid-uid-1", json!({ "pin": "1234" })).await;
    assert_eq!(status, StatusCode::OK);
    let kid_token = session["token"].as_str().unwrap().to_owned();
    let (_, libraries) = send(&app, Method::GET, "/api/v1/libraries", &kid_token, None).await;
    assert_eq!(libraries.as_array().unwrap().len(), 1);
    let (status, session) = open("sam-uid-1", json!({})).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        session["user"]["id"], sam_id,
        "the adopted account, with its history"
    );
    assert_eq!(
        open("owner-uid-1", json!({ "pin": "1234" })).await.0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        open("owner-uid-1", json!({ "password": PASSWORD })).await.0,
        StatusCode::OK
    );
    let own = |uid: &'static str| {
        let app = app.clone();
        let manage = manage.clone();
        async move {
            send(
                &app,
                Method::POST,
                &format!("/api/v1/household/people/{uid}/session"),
                &manage,
                Some(json!({})),
            )
            .await
            .0
        }
    };
    assert_eq!(
        own("owner-uid-1").await,
        StatusCode::OK,
        "the owner's own manage token opens their session"
    );
    assert_eq!(own("sam-uid-1").await, StatusCode::OK, "sam has no PIN");
    assert_eq!(
        own("kid-uid-1").await,
        StatusCode::UNAUTHORIZED,
        "not someone else's PIN"
    );
    assert_eq!(common::me_status(&app, &tv).await, StatusCode::UNAUTHORIZED);

    // Too many wrong PINs.
    for _ in 0..10 {
        open("kid-uid-1", json!({ "pin": "9999" })).await;
    }
    assert_eq!(
        open("kid-uid-1", json!({ "pin": "1234" })).await.0,
        StatusCode::TOO_MANY_REQUESTS
    );

    // Removing a person releases the account and signs it out.
    let (status, _) = send(
        &app,
        Method::DELETE,
        "/api/v1/household/people/sam-uid-1",
        &manage,
        None,
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(open("sam-uid-1", json!({})).await.0, StatusCode::NOT_FOUND);
}

async fn put(app: &Router, token: &str, base: i64) -> (StatusCode, Value) {
    send(
        app,
        Method::PUT,
        "/api/v1/household/config",
        token,
        Some(json!({ "base_version": base, "config": format!("sealed-{base}") })),
    )
    .await
}

#[tokio::test]
async fn the_master_keeps_the_config_and_households_stay_apart() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (_, friend) = create_user(&app, &owner, "friend", "admin").await;
    let (_, user) = create_user(&app, &owner, "user", "user").await;
    let manage = link(&app, &owner, H, "owner-uid-1").await;
    let tv = install(&app, &manage).await;

    let health = json(common::get(&app, "/api/v1/health").await).await;
    assert!(
        health["household"].is_null(),
        "not a master before a config is kept"
    );

    let (status, config) = send(&app, Method::GET, "/api/v1/household/config", &tv, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(config["version"], 0);
    assert_eq!(
        put(&app, &tv, 0).await.0,
        StatusCode::FORBIDDEN,
        "an install doesn't write"
    );
    let (status, saved) = put(&app, &manage, 0).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(saved["version"], 1);
    assert_eq!(
        put(&app, &manage, 0).await.0,
        StatusCode::CONFLICT,
        "based on an old version"
    );
    let (_, config) = send(&app, Method::GET, "/api/v1/household/config", &owner, None).await;
    assert_eq!(
        config["config"], "sealed-0",
        "one of its people's sessions reads it"
    );
    let health = json(common::get(&app, "/api/v1/health").await).await;
    assert_eq!(health["household"], H);
    assert!(!health.to_string().contains("sealed"));

    // A friend (an admin here) and a person outside the household can't reach it.
    assert_eq!(
        send(&app, Method::GET, "/api/v1/household/config", &friend, None)
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        send(&app, Method::GET, "/api/v1/household/config", &user, None)
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    let (status, _) = send(
        &app,
        Method::POST,
        "/api/v1/household/link",
        &friend,
        Some(json!({ "household_id": H, "person_uid": "friend-uid-1", "name": "x" })),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "not someone else's household"
    );

    // The friend's own household sees only its own people.
    let theirs = link(&app, &friend, OTHER, "friend-uid-1").await;
    send(
        &app,
        Method::PUT,
        "/api/v1/household/people/kid-uid-1",
        &manage,
        Some(json!({ "display_name": "Kid", "pin": "1234", "library_ids": [] })),
    )
    .await;
    let (_, people) = send(&app, Method::GET, "/api/v1/household/people", &theirs, None).await;
    assert_eq!(people.as_array().unwrap().len(), 1);
    let (status, _) = send(
        &app,
        Method::POST,
        "/api/v1/household/people/kid-uid-1/session",
        &theirs,
        Some(json!({ "pin": "1234" })),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (_, config) = send(&app, Method::GET, "/api/v1/household/config", &theirs, None).await;
    assert!(
        config["config"].is_null(),
        "their own (empty) config, not ours"
    );

    // Profiles: the friend doesn't see our kid; our owner doesn't see accounts outside the household.
    let (_, profiles) = send(&app, Method::GET, "/api/v1/profiles", &friend, None).await;
    assert!(profiles.as_array().unwrap().is_empty(), "{profiles}");
    let (_, profiles) = send(&app, Method::GET, "/api/v1/profiles", &owner, None).await;
    let kid_id = profiles[0]["id"].clone();
    assert_eq!(profiles.as_array().unwrap().len(), 1);
    let (status, _) = send(
        &app,
        Method::POST,
        "/api/v1/auth/switch",
        &friend,
        Some(json!({ "user_id": kid_id, "pin": "1234" })),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn a_server_leaves_its_household_and_joins_another_keeping_history() {
    let (state, _dir) = common::state().await;
    let db = state.db.clone();
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let (sam_id, sam) = create_user(&app, &owner, "sam", "user").await;
    let manage = link(&app, &owner, H, "owner-uid-1").await;
    let (status, _) = send(
        &app,
        Method::PUT,
        "/api/v1/household/people/sam-uid-1",
        &manage,
        Some(json!({ "display_name": "Sam", "adopt_user_id": sam_id, "library_ids": [] })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    // History hangs off the account id: the account must stay as it is.
    let account = || {
        sqlx::query_as::<_, (i64,)>("SELECT COUNT(*) FROM users WHERE id = ?")
            .bind(sam_id)
            .fetch_one(&db)
    };

    // Only the owner makes the server leave.
    let (status, _) = send(&app, Method::DELETE, "/api/v1/household", &sam, None).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, former) = send(&app, Method::DELETE, "/api/v1/household", &owner, None).await;
    assert_eq!(status, StatusCode::OK);
    let sam_was = former
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["uid"] == "sam-uid-1")
        .unwrap();
    assert_eq!(sam_was["user_id"], sam_id);

    // The old household's tokens are gone; the accounts stay, in no household.
    let (status, _) = send(&app, Method::GET, "/api/v1/household/people", &manage, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let linked: (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM users WHERE household_id IS NOT NULL")
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(linked.0, 0);
    assert_eq!(account().await.unwrap().0, 1);

    // Another household links it, and adopts the same account.
    let manage = link(&app, &owner, OTHER, "owner-uid-2").await;
    let (status, body) = send(
        &app,
        Method::PUT,
        "/api/v1/household/people/sam-uid-2",
        &manage,
        Some(json!({ "display_name": "Sam", "adopt_user_id": sam_id, "library_ids": [] })),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let (household, uid): (Option<String>, Option<String>) =
        sqlx::query_as("SELECT household_id, person_uid FROM users WHERE id = ?")
            .bind(sam_id)
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(
        (household.as_deref(), uid.as_deref()),
        (Some(OTHER), Some("sam-uid-2"))
    );
}
