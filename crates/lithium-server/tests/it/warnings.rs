use crate::common;

use axum::http::{Method, StatusCode};
use common::{call, create_user, json, setup_owner};
use lithium_server::build_router;
use lithium_server::metadata::set_setting;
use serde_json::Value;

/// The warnings' kinds and pages, as `token` gets them.
async fn kinds(app: &axum::Router, token: &str) -> Vec<(String, String)> {
    let response = call(
        app,
        Method::GET,
        "/api/v1/server/warnings",
        Some(token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    json(response)
        .await
        .as_array()
        .unwrap()
        .iter()
        .map(|w: &Value| {
            (
                w["kind"].as_str().unwrap().to_owned(),
                w["path"].as_str().unwrap().to_owned(),
            )
        })
        .collect()
}

#[tokio::test]
async fn warnings_for_admins_with_their_settings_page() {
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let db = &state.db;

    // A fresh server: daily backups kept on its own disk, nothing else.
    let same_disk = (
        "backup_same_disk".to_owned(),
        "/settings/backups".to_owned(),
    );
    assert_eq!(kinds(&app, &owner).await, vec![same_disk.clone()]);

    set_setting(db, "public_name", Some("media.example.com"))
        .await
        .unwrap();
    set_setting(db, "public_name_status", Some("missing"))
        .await
        .unwrap();
    set_setting(db, "subtitle_languages", Some(r#"["fre"]"#))
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO indexers (name, kind, url, enabled, last_error, created_at)
         VALUES ('Broken', 'torznab', 'http://127.0.0.1:9', 1, 'timed out', '2026-01-01'),
                ('Off', 'torznab', 'http://127.0.0.1:9', 0, 'timed out', '2026-01-01')",
    )
    .execute(db)
    .await
    .unwrap();
    let response = call(
        &app,
        Method::GET,
        "/api/v1/server/warnings",
        Some(&owner),
        None,
    )
    .await;
    let all = json(response).await;
    let texts: Vec<&str> = all
        .as_array()
        .unwrap()
        .iter()
        .map(|w| w["text"].as_str().unwrap())
        .collect();
    assert!(
        texts.iter().any(|t| t.contains("media.example.com")),
        "{texts:?}"
    );
    assert!(
        texts
            .iter()
            .any(|t| t == &"Indexer Broken fails: timed out"),
        "{texts:?}"
    );
    // A turned-off indexer's old error isn't a warning.
    assert!(!texts.iter().any(|t| t.contains("Off")), "{texts:?}");
    assert_eq!(
        kinds(&app, &owner).await,
        vec![
            ("public_name".into(), "/settings/server".into()),
            same_disk.clone(),
            ("indexer".into(), "/settings/indexers".into()),
            ("subtitles_key".into(), "/settings/subtitles".into()),
        ]
    );

    // Fixed: verified, and backups turned off.
    set_setting(db, "public_name_status", Some("verified"))
        .await
        .unwrap();
    let backups = json(
        call(
            &app,
            Method::GET,
            "/api/v1/server/backups/settings",
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    let mut settings = backups["settings"].clone();
    settings["schedule"]["every"] = "off".into();
    let off = call(
        &app,
        Method::PUT,
        "/api/v1/server/backups/settings",
        Some(&owner),
        Some(serde_json::json!({ "settings": settings })),
    )
    .await;
    assert!(off.status().is_success(), "{}", off.status());
    assert_eq!(kinds(&app, &owner).await.len(), 2);

    // An admin sees them; a user doesn't.
    let (_, admin) = create_user(&app, &owner, "ada", "admin").await;
    assert_eq!(kinds(&app, &admin).await.len(), 2);
    let (_, user) = create_user(&app, &owner, "sam", "user").await;
    let response = call(
        &app,
        Method::GET,
        "/api/v1/server/warnings",
        Some(&user),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
}

/// The warnings' texts, as `token` gets them.
async fn texts(app: &axum::Router, token: &str) -> Vec<String> {
    let response = call(
        app,
        Method::GET,
        "/api/v1/server/warnings",
        Some(token),
        None,
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    json(response)
        .await
        .as_array()
        .unwrap()
        .iter()
        .map(|w| w["text"].as_str().unwrap().to_owned())
        .collect()
}

async fn ack(app: &axum::Router, token: &str, kind: &str, text: &str) -> StatusCode {
    call(
        app,
        Method::POST,
        "/api/v1/server/warnings/ack",
        Some(token),
        Some(serde_json::json!({ "kind": kind, "text": text })),
    )
    .await
    .status()
}

#[tokio::test]
async fn got_it_hides_a_warning_for_that_person_while_it_reads_the_same() {
    let (state, _data) = common::state().await;
    let app = build_router(state.clone(), None);
    let owner = setup_owner(&app).await;
    let (_, admin) = create_user(&app, &owner, "ada", "admin").await;
    let (_, user) = create_user(&app, &owner, "sam", "user").await;
    let db = &state.db;
    let set_error = |error: &'static str| {
        sqlx::query("UPDATE indexers SET last_error = ?")
            .bind(error)
            .execute(db)
    };
    sqlx::query(
        "INSERT INTO indexers (name, kind, url, enabled, last_error, created_at)
         VALUES ('Broken', 'torznab', 'http://127.0.0.1:9', 1, 'timed out', '2026-01-01')",
    )
    .execute(db)
    .await
    .unwrap();
    let broken = "Indexer Broken fails: timed out";
    assert!(texts(&app, &owner).await.contains(&broken.to_owned()));

    // Acknowledged: gone for the owner (twice is fine), still there for another admin.
    assert_eq!(
        ack(&app, &owner, "indexer", broken).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        ack(&app, &owner, "indexer", broken).await,
        StatusCode::NO_CONTENT
    );
    assert!(!texts(&app, &owner).await.contains(&broken.to_owned()));
    assert!(texts(&app, &admin).await.contains(&broken.to_owned()));
    assert_eq!(
        ack(&app, &user, "indexer", broken).await,
        StatusCode::FORBIDDEN
    );

    // A new reason is a new warning.
    set_error("refused").await.unwrap();
    assert!(
        texts(&app, &owner)
            .await
            .contains(&"Indexer Broken fails: refused".to_owned())
    );

    // Fixed, then broken again the same way: it shows again.
    set_error("timed out").await.unwrap();
    assert_eq!(
        ack(&app, &owner, "indexer", broken).await,
        StatusCode::NO_CONTENT
    );
    sqlx::query("UPDATE indexers SET last_error = NULL")
        .execute(db)
        .await
        .unwrap();
    assert!(
        !texts(&app, &owner)
            .await
            .iter()
            .any(|t| t.starts_with("Indexer"))
    );
    set_error("timed out").await.unwrap();
    assert!(texts(&app, &owner).await.contains(&broken.to_owned()));
}
