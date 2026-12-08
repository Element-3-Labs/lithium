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
