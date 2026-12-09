use crate::common;

use axum::http::{StatusCode, header};
use common::{get, json};
use lithium_server::build_router;

#[tokio::test]
async fn health_reports_status_version_and_identity() {
    let (state, _dir) = common::state().await;
    let identity = state.identity.clone();
    let app = build_router(state, None);

    let response = get(&app, "/api/v1/health").await;
    assert_eq!(response.status(), StatusCode::OK);
    let body = json(response).await;
    assert_eq!(body["status"], "ok");
    assert_eq!(body["version"], lithium_server::VERSION);
    assert_eq!(body["server_id"], identity.server_id.as_str());
    assert_eq!(body["server_name"], identity.name.as_str());
    assert_eq!(body["public_key"], identity.public_key.as_str());
    assert_eq!(identity.public_key.len(), 52);
}

#[tokio::test]
async fn health_is_degraded_when_database_is_unreachable() {
    let (state, _dir) = common::state().await;
    state.db.close().await;
    let app = build_router(state, None);

    let response = get(&app, "/api/v1/health").await;
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(json(response).await["status"], "degraded");
}

#[tokio::test]
async fn unknown_api_route_is_problem_404() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);

    for uri in ["/api/v1/does-not-exist", "/api", "/api/v2/health"] {
        let response = get(&app, uri).await;
        assert_eq!(response.status(), StatusCode::NOT_FOUND, "{uri}");
        assert_eq!(
            response.headers()[header::CONTENT_TYPE],
            "application/problem+json",
            "{uri}"
        );
        let body = json(response).await;
        assert_eq!(body["status"], 404);
        assert_eq!(body["title"], "Not Found");
    }
}

#[tokio::test]
async fn openapi_document_is_3_1_and_describes_health() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);

    let response = get(&app, "/api/v1/openapi.json").await;
    assert_eq!(response.status(), StatusCode::OK);
    let doc = json(response).await;
    assert!(
        doc["openapi"].as_str().unwrap().starts_with("3.1"),
        "{}",
        doc["openapi"]
    );

    let health = &doc["paths"]["/api/v1/health"]["get"];
    assert!(health["responses"]["200"].is_object());
    assert!(health["responses"]["503"].is_object());
    let schema = &doc["components"]["schemas"]["Health"]["properties"];
    for field in ["status", "version", "server_id", "server_name"] {
        assert!(
            schema[field].is_object(),
            "Health.{field} missing from schema"
        );
    }
}

#[tokio::test]
async fn every_documented_get_path_is_served() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let doc = json(get(&app, "/api/v1/openapi.json").await).await;

    for (path, item) in doc["paths"].as_object().unwrap() {
        if item.get("get").is_some() && !path.contains('{') && path != "/api/v1/events" {
            let status = get(&app, path).await.status();
            assert_ne!(
                status,
                StatusCode::NOT_FOUND,
                "{path} is documented but not served"
            );
        }
    }
}

#[tokio::test]
async fn openapi_declares_auth_schemes_and_public_endpoints() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let doc = json(get(&app, "/api/v1/openapi.json").await).await;

    let schemes = &doc["components"]["securitySchemes"];
    assert_eq!(schemes["bearer"]["scheme"], "bearer");
    assert_eq!(schemes["cookie"]["in"], "cookie");
    assert_eq!(schemes["cookie"]["name"], "lithium_session");
    assert!(doc["security"].as_array().is_some_and(|s| !s.is_empty()));

    // Public operations override the default with an empty requirement.
    for (path, method) in [
        ("/api/v1/health", "get"),
        ("/api/v1/openapi.json", "get"),
        ("/api/v1/setup", "get"),
        ("/api/v1/setup", "post"),
        ("/api/v1/auth/login", "post"),
    ] {
        let security = &doc["paths"][path][method]["security"];
        assert_eq!(security, &serde_json::json!([{}]), "{method} {path}");
    }
    for path in [
        "/api/v1/me",
        "/api/v1/users",
        "/api/v1/users/{id}",
        "/api/v1/me/devices/{id}",
    ] {
        assert!(doc["paths"][path].is_object(), "{path} not documented");
    }
}

#[test]
fn operation_ids_are_unique_and_query_params_are_in_query() {
    let doc: serde_json::Value =
        serde_json::from_str(&lithium_server::api::openapi_document()).unwrap();
    let mut ids = std::collections::HashSet::new();
    for (path, item) in doc["paths"].as_object().unwrap() {
        for (method, operation) in item.as_object().unwrap() {
            if let Some(id) = operation["operationId"].as_str() {
                assert!(
                    ids.insert(id.to_owned()),
                    "duplicate operationId {id} ({method} {path})"
                );
            }
            for param in operation["parameters"].as_array().into_iter().flatten() {
                if param["in"] == "path" {
                    let name = param["name"].as_str().unwrap();
                    assert!(
                        path.contains(&format!("{{{name}}}")),
                        "{method} {path}: `{name}` is not a path parameter"
                    );
                }
            }
        }
    }
}

#[test]
fn operations_name_the_narrowest_token_scope() {
    let doc: serde_json::Value =
        serde_json::from_str(&lithium_server::api::openapi_document()).unwrap();
    for (path, method, scope) in [
        ("/api/v1/libraries", "get", Some("read")),
        ("/api/v1/items/playable", "post", Some("read")),
        ("/api/v1/items/{id}/progress", "put", Some("control")),
        ("/api/v1/libraries/{id}/scan", "post", Some("manage")),
        ("/api/v1/users", "post", Some("full")),
        ("/api/v1/health", "get", None),
    ] {
        let found = doc["paths"][path][method]["x-scope"].as_str();
        assert_eq!(found, scope, "{method} {path}");
    }
}

#[test]
fn every_schema_reference_resolves() {
    fn refs(value: &serde_json::Value, out: &mut Vec<String>) {
        match value {
            serde_json::Value::Object(map) => {
                for (key, v) in map {
                    match (key.as_str(), v.as_str()) {
                        ("$ref", Some(r)) => out.push(r.to_owned()),
                        _ => refs(v, out),
                    }
                }
            }
            serde_json::Value::Array(items) => items.iter().for_each(|v| refs(v, out)),
            _ => {}
        }
    }
    let doc: serde_json::Value =
        serde_json::from_str(&lithium_server::api::openapi_document()).unwrap();
    let mut all = Vec::new();
    refs(&doc, &mut all);
    let schemas = &doc["components"]["schemas"];
    for reference in all {
        let name = reference
            .strip_prefix("#/components/schemas/")
            .unwrap_or(&reference);
        assert!(schemas.get(name).is_some(), "unresolved {reference}");
    }
}

#[tokio::test]
async fn apps_on_other_origins_get_cors_without_credentials() {
    let (state, _dir) = common::state().await;
    let app = lithium_server::build_router(state, None);
    let preflight = axum::http::Request::builder()
        .method(axum::http::Method::OPTIONS)
        .uri("/api/v1/me")
        .header("origin", "tauri://localhost")
        .header("access-control-request-method", "GET")
        .header("access-control-request-headers", "authorization")
        .body(axum::body::Body::empty())
        .unwrap();
    use tower::ServiceExt;
    let response = app.clone().oneshot(preflight).await.unwrap();
    assert!(response.status().is_success());
    assert_eq!(response.headers()["access-control-allow-origin"], "*");
    assert!(
        response
            .headers()
            .get("access-control-allow-credentials")
            .is_none()
    );
    let get = axum::http::Request::get("/api/v1/health")
        .header("origin", "tauri://localhost")
        .body(axum::body::Body::empty())
        .unwrap();
    let response = app.oneshot(get).await.unwrap();
    assert_eq!(response.headers()["access-control-allow-origin"], "*");
}

/// `x-admin` marks exactly the operations a regular person is refused as not an admin: each is
/// called as one (path values `1`, no body), and refused ones answer with [`ADMINS_ONLY`].
#[tokio::test]
async fn x_admin_marks_exactly_the_operations_refused_to_non_admins() {
    use axum::http::Method;
    use lithium_server::auth::ADMINS_ONLY;
    use std::collections::BTreeSet;

    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = common::setup_owner(&app).await;
    let (_, mut token) = common::create_user(&app, &owner, "robin", "user").await;
    let doc: serde_json::Value =
        serde_json::from_str(&lithium_server::api::openapi_document()).unwrap();

    let (mut marked, mut refused) = (BTreeSet::new(), BTreeSet::new());
    for (path, item) in doc["paths"].as_object().unwrap() {
        let uri = path
            .split('/')
            .map(|s| if s.starts_with('{') { "1" } else { s })
            .collect::<Vec<_>>()
            .join("/");
        for (method, operation) in item.as_object().unwrap() {
            let Ok(method) = method.to_uppercase().parse::<Method>() else {
                continue;
            };
            let name = format!("{method} {path}");
            if operation["x-admin"] == true {
                marked.insert(name.clone());
            }
            // Signing out (or anything ending the session) mid-way: sign in again and retry.
            for _ in 0..2 {
                let call = common::call(&app, method.clone(), &uri, Some(&token), None);
                let Ok(response) =
                    tokio::time::timeout(std::time::Duration::from_secs(5), call).await
                else {
                    break;
                };
                if response.status() == StatusCode::UNAUTHORIZED {
                    token = common::login(&app, "robin", common::PASSWORD).await;
                    continue;
                }
                if response.status() == StatusCode::FORBIDDEN
                    && json(response).await["detail"] == ADMINS_ONLY
                {
                    refused.insert(name.clone());
                }
                break;
            }
        }
    }
    let unmarked: Vec<_> = refused.difference(&marked).collect();
    let open: Vec<_> = marked.difference(&refused).collect();
    assert!(
        unmarked.is_empty() && open.is_empty(),
        "refused but not marked x-admin: {unmarked:#?}\nmarked x-admin but not refused: {open:#?}"
    );
    assert!(
        refused.len() > 100,
        "{} admin-only operations",
        refused.len()
    );
}
