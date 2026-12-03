use crate::common;

use axum::http::{Method, StatusCode};
use common::{call, json, setup_owner};
use lithium_server::build_router;
use serde_json::json;

#[tokio::test]
async fn a_persons_equalizer_is_kept_and_checked() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = setup_owner(&app).await;
    let get = || {
        call(
            &app,
            Method::GET,
            "/api/v1/me/equalizer",
            Some(&owner),
            None,
        )
    };
    let put = |body| {
        call(
            &app,
            Method::PUT,
            "/api/v1/me/equalizer",
            Some(&owner),
            Some(body),
        )
    };

    // Off until set.
    let first = json(get().await).await;
    assert_eq!(first["enabled"], false);
    assert_eq!(first["preset"], "flat");
    assert_eq!(first["genre_presets"], false);

    let mine = json!({
        "enabled": true, "preset": "rock", "bands": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "preamp": 0,
        "custom": [{ "id": "night", "name": " Night ", "bands": [-3, -2, 0, 0, 0, 0, 0, 0, -2, -4], "preamp": -1 }],
        "styles": [{ "genre": "Hard Rock", "preset": "bass-boost" }, { "genre": " jazz ", "preset": "night" }],
        "genre_presets": true,
    });
    assert_eq!(put(mine).await.status(), StatusCode::OK);
    let kept = json(get().await).await;
    assert_eq!(kept["preset"], "rock");
    assert_eq!(kept["genre_presets"], true);
    assert_eq!(kept["custom"][0]["name"], "Night", "trimmed");
    assert_eq!(
        kept["styles"][1],
        json!({ "genre": "jazz", "preset": "night" })
    );

    for bad in [
        json!({ "enabled": true, "preset": "rock", "bands": [13, 0, 0, 0, 0, 0, 0, 0, 0, 0], "preamp": 0 }),
        json!({ "enabled": true, "preset": "nope", "bands": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "preamp": 0 }),
        json!({ "enabled": true, "preset": "flat", "bands": [0, 0, 0], "preamp": 0 }),
        json!({ "enabled": true, "preset": "flat", "bands": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "preamp": 0,
                "styles": [{ "genre": "", "preset": "rock" }] }),
    ] {
        // Out of range: 400; not the right shape: 422.
        let status = put(bad.clone()).await.status();
        assert!(
            matches!(
                status,
                StatusCode::BAD_REQUEST | StatusCode::UNPROCESSABLE_ENTITY
            ),
            "{bad}: {status}"
        );
    }
    assert_eq!(
        json(get().await).await["preset"],
        "rock",
        "a refused one changes nothing"
    );

    // Saved before the option existed: off.
    let old = json!({ "enabled": true, "preset": "rock", "bands": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "preamp": 0 });
    assert_eq!(put(old).await.status(), StatusCode::OK);
    assert_eq!(json(get().await).await["genre_presets"], false);
}
