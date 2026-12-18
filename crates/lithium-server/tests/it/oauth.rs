//! Agents sign in through the browser (OAuth 2.1 for MCP): metadata, registration, the person's
//! consent, the code exchange, and what the token may then do.

use crate::common::{self, call, json};

use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use lithium_server::build_router;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tower::ServiceExt;

const VERIFIER: &str = "a-verifier-of-at-least-forty-three-characters-0123456789";
const REDIRECT: &str = "http://127.0.0.1:5000/callback";
const ZOE: &str = "5a5a5a5a-0000-4000-8000-000000000009";

fn challenge() -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(VERIFIER.as_bytes()))
}

async fn send(app: &axum::Router, request: Request<Body>) -> axum::response::Response {
    app.clone().oneshot(request).await.unwrap()
}

async fn register(app: &axum::Router, redirect: &str) -> axum::response::Response {
    call(
        app,
        Method::POST,
        "/oauth/register",
        None,
        Some(json!({ "client_name": "Claude Code", "redirect_uris": [redirect],
            "token_endpoint_auth_method": "none", "grant_types": ["authorization_code", "refresh_token"] })),
    )
    .await
}

/// Opens `/oauth/authorize` and returns the consent page's request id.
async fn authorize(app: &axum::Router, client: &str, redirect: &str) -> String {
    let uri = format!(
        "/oauth/authorize?response_type=code&client_id={client}&redirect_uri={}&code_challenge={}\
         &code_challenge_method=S256&state=xyz&resource=http%3A%2F%2Flocalhost%2Fmcp",
        urlencoding(redirect),
        challenge()
    );
    let response = common::get(app, &uri).await;
    assert!(response.status().is_redirection(), "{}", response.status());
    let to = response.headers()[header::LOCATION].to_str().unwrap();
    to.strip_prefix("/connect-agent?request=")
        .unwrap_or_else(|| panic!("{to}"))
        .to_owned()
}

fn urlencoding(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

fn query_param(url: &str, key: &str) -> Option<String> {
    let query = url.split_once('?')?.1;
    query.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        (k == key).then(|| v.to_owned())
    })
}

async fn exchange(
    app: &axum::Router,
    client: &str,
    code: &str,
    verifier: &str,
) -> axum::response::Response {
    let body = format!(
        "grant_type=authorization_code&code={code}&redirect_uri={}&client_id={client}&code_verifier={verifier}",
        urlencoding(REDIRECT)
    );
    send(
        app,
        Request::post("/oauth/token")
            .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
            .body(Body::from(body))
            .unwrap(),
    )
    .await
}

async fn mcp(app: &axum::Router, token: Option<&str>, message: Value) -> axum::response::Response {
    call(app, Method::POST, "/mcp", token, Some(message)).await
}

#[tokio::test]
async fn an_agent_signs_in_through_the_browser_as_the_chosen_profile() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = common::setup_owner(&app).await;

    // Metadata, as the agent finds it from the address it was given.
    let unsigned = mcp(
        &app,
        None,
        json!({ "jsonrpc": "2.0", "id": 1, "method": "ping" }),
    )
    .await;
    assert_eq!(unsigned.status(), StatusCode::UNAUTHORIZED);
    let challenge_header = unsigned.headers()[header::WWW_AUTHENTICATE]
        .to_str()
        .unwrap();
    assert_eq!(
        challenge_header,
        "Bearer resource_metadata=\"http://localhost/.well-known/oauth-protected-resource/mcp\""
    );
    let resource = json(
        send(
            &app,
            Request::get("/.well-known/oauth-protected-resource/mcp")
                .header(header::HOST, "media.example:8730")
                .body(Body::empty())
                .unwrap(),
        )
        .await,
    )
    .await;
    assert_eq!(resource["resource"], "http://media.example:8730/mcp");
    assert_eq!(
        resource["authorization_servers"][0],
        "http://media.example:8730"
    );
    let server = json(common::get(&app, "/.well-known/oauth-authorization-server").await).await;
    assert_eq!(server["token_endpoint"], "http://localhost/oauth/token");
    assert_eq!(server["code_challenge_methods_supported"], json!(["S256"]));

    // Registration: only redirects an agent can safely use.
    assert_eq!(
        register(&app, "http://evil.example/callback")
            .await
            .status(),
        StatusCode::BAD_REQUEST
    );
    let registered = register(&app, REDIRECT).await;
    assert_eq!(registered.status(), StatusCode::CREATED);
    let client = json(registered).await["client_id"]
        .as_str()
        .unwrap()
        .to_owned();

    // An unknown redirect is refused on the spot, never followed.
    let wrong = common::get(
        &app,
        &format!(
            "/oauth/authorize?response_type=code&client_id={client}&redirect_uri={}&code_challenge={}&code_challenge_method=S256",
            urlencoding("https://other.example/cb"),
            challenge()
        ),
    )
    .await;
    assert_eq!(wrong.status(), StatusCode::BAD_REQUEST);
    // Without PKCE the agent is told so at its redirect.
    let plain = common::get(
        &app,
        &format!(
            "/oauth/authorize?response_type=code&client_id={client}&redirect_uri={}&state=s",
            urlencoding(REDIRECT)
        ),
    )
    .await;
    let back = plain.headers()[header::LOCATION].to_str().unwrap();
    assert!(back.starts_with(REDIRECT), "{back}");
    assert_eq!(
        query_param(back, "error").as_deref(),
        Some("invalid_request")
    );

    // The person opens the consent page: it names the agent, and only a signed-in app approves.
    let request = authorize(&app, &client, "http://127.0.0.1:61234/callback").await;
    assert_eq!(
        common::get(&app, &format!("/api/v1/oauth/requests/{request}"))
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );
    let shown = json(
        call(
            &app,
            Method::GET,
            &format!("/api/v1/oauth/requests/{request}"),
            Some(&owner),
            None,
        )
        .await,
    )
    .await;
    assert_eq!(shown["client_name"], "Claude Code");
    assert_eq!(shown["return_to"], "127.0.0.1");

    // Zoé, a profile of the owner, is who it acts as, at the everyday level.
    let put = call(
        &app,
        Method::PUT,
        &format!("/api/v1/me/profiles/{ZOE}"),
        Some(&owner),
        Some(json!({ "display_name": "Zoé", "library_ids": [] })),
    )
    .await;
    assert!(put.status().is_success(), "{}", put.status());
    let family =
        json(call(&app, Method::GET, "/api/v1/me/profiles", Some(&owner), None).await).await;
    let zoe = family
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["uid"] == ZOE)
        .unwrap()["id"]
        .as_i64()
        .unwrap();
    // A profile has no "run the server" level.
    let manage = call(
        &app,
        Method::POST,
        &format!("/api/v1/oauth/requests/{request}/approve"),
        Some(&owner),
        Some(json!({ "profile_id": zoe, "scope": "manage", "expires_days": 30 })),
    )
    .await;
    assert_eq!(manage.status(), StatusCode::BAD_REQUEST);
    let approved = call(
        &app,
        Method::POST,
        &format!("/api/v1/oauth/requests/{request}/approve"),
        Some(&owner),
        Some(json!({ "profile_id": zoe, "scope": "control", "expires_days": 30 })),
    )
    .await;
    assert_eq!(approved.status(), StatusCode::OK);
    let redirect = json(approved).await["redirect"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(
        redirect.starts_with("http://127.0.0.1:61234/callback?code="),
        "{redirect}"
    );
    assert_eq!(query_param(&redirect, "state").as_deref(), Some("xyz"));
    let code = query_param(&redirect, "code").unwrap();

    // The exchange: the verifier must match, and a code works once.
    let wrong_verifier = exchange(&app, &client, &code, &"x".repeat(50)).await;
    assert_eq!(wrong_verifier.status(), StatusCode::BAD_REQUEST);
    assert_eq!(json(wrong_verifier).await["error"], "invalid_grant");
    // The failed try used the code up: sign in again.
    let request = authorize(&app, &client, REDIRECT).await;
    let approved = call(
        &app,
        Method::POST,
        &format!("/api/v1/oauth/requests/{request}/approve"),
        Some(&owner),
        Some(json!({ "profile_id": zoe, "scope": "control", "expires_days": 30 })),
    )
    .await;
    let code = query_param(json(approved).await["redirect"].as_str().unwrap(), "code").unwrap();
    let issued = exchange(&app, &client, &code, VERIFIER).await;
    assert_eq!(issued.status(), StatusCode::OK);
    let issued = json(issued).await;
    assert_eq!(issued["token_type"], "Bearer");
    assert_eq!(issued["expires_in"], 30 * 86_400);
    let token = issued["access_token"].as_str().unwrap().to_owned();
    assert_eq!(
        exchange(&app, &client, &code, VERIFIER).await.status(),
        StatusCode::BAD_REQUEST
    );

    // The token works on /mcp, as Zoé, within its level.
    let tools = mcp(
        &app,
        Some(&token),
        json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }),
    )
    .await;
    assert_eq!(tools.status(), StatusCode::OK);
    assert!(json(tools).await["result"]["tools"].as_array().is_some());
    let me = json(call(&app, Method::GET, "/api/v1/me", Some(&token), None).await).await;
    assert_eq!(me["display_name"], "Zoé");
    assert_eq!(
        call(
            &app,
            Method::POST,
            "/api/v1/libraries/1/scan",
            Some(&token),
            None
        )
        .await
        .status(),
        StatusCode::FORBIDDEN
    );

    // The holder sees it on Agents & API, for Zoé, and revokes it.
    let tokens = json(call(&app, Method::GET, "/api/v1/me/tokens", Some(&owner), None).await).await;
    let connected = tokens
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["name"] == "Claude Code")
        .unwrap();
    assert_eq!(connected["profile"], "Zoé");
    assert_eq!(connected["scope"], "control");
    let revoked = call(
        &app,
        Method::DELETE,
        &format!("/api/v1/me/tokens/{}", connected["id"]),
        Some(&owner),
        None,
    )
    .await;
    assert_eq!(revoked.status(), StatusCode::NO_CONTENT);
    let after = mcp(
        &app,
        Some(&token),
        json!({ "jsonrpc": "2.0", "id": 3, "method": "ping" }),
    )
    .await;
    assert_eq!(after.status(), StatusCode::UNAUTHORIZED);
    assert!(after.headers().contains_key(header::WWW_AUTHENTICATE));
}

#[tokio::test]
async fn refusing_an_agent_tells_it_and_only_the_holder_approves() {
    let (state, _dir) = common::state().await;
    let app = build_router(state, None);
    let owner = common::setup_owner(&app).await;
    let (_, user) = common::create_user(&app, &owner, "sam", "user").await;
    let client = json(register(&app, REDIRECT).await).await["client_id"]
        .as_str()
        .unwrap()
        .to_owned();

    // A regular person can't give the "run the server" level, even as themselves.
    let request = authorize(&app, &client, REDIRECT).await;
    let manage = call(
        &app,
        Method::POST,
        &format!("/api/v1/oauth/requests/{request}/approve"),
        Some(&user),
        Some(json!({ "scope": "manage", "expires_days": null })),
    )
    .await;
    assert_eq!(manage.status(), StatusCode::BAD_REQUEST);
    // Nor act as someone else's profile.
    let other = call(
        &app,
        Method::POST,
        &format!("/api/v1/oauth/requests/{request}/approve"),
        Some(&user),
        Some(json!({ "profile_id": 1, "scope": "read", "expires_days": null })),
    )
    .await;
    assert_eq!(other.status(), StatusCode::BAD_REQUEST);
    // An API token can't approve: only a signed-in app.
    let made = call(
        &app,
        Method::POST,
        "/api/v1/me/tokens",
        Some(&owner),
        Some(json!({ "name": "script", "scope": "full", "expires_days": 1 })),
    )
    .await;
    let script = json(made).await["secret"].as_str().unwrap().to_owned();
    assert_eq!(
        call(
            &app,
            Method::POST,
            &format!("/api/v1/oauth/requests/{request}/approve"),
            Some(&script),
            Some(json!({ "scope": "read", "expires_days": null })),
        )
        .await
        .status(),
        StatusCode::FORBIDDEN
    );

    let denied = call(
        &app,
        Method::POST,
        &format!("/api/v1/oauth/requests/{request}/deny"),
        Some(&user),
        None,
    )
    .await;
    assert_eq!(denied.status(), StatusCode::OK);
    let back = json(denied).await["redirect"].as_str().unwrap().to_owned();
    assert_eq!(
        query_param(&back, "error").as_deref(),
        Some("access_denied")
    );
    assert_eq!(query_param(&back, "state").as_deref(), Some("xyz"));
    // The request is gone: approving it now finds nothing.
    assert_eq!(
        call(
            &app,
            Method::POST,
            &format!("/api/v1/oauth/requests/{request}/approve"),
            Some(&user),
            Some(json!({ "scope": "read", "expires_days": null })),
        )
        .await
        .status(),
        StatusCode::NOT_FOUND
    );

    // A refresh token isn't offered: the agent signs in again.
    let refresh = send(
        &app,
        Request::post("/oauth/token")
            .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded")
            .body(Body::from("grant_type=refresh_token&refresh_token=x"))
            .unwrap(),
    )
    .await;
    assert_eq!(refresh.status(), StatusCode::BAD_REQUEST);
    assert_eq!(json(refresh).await["error"], "unsupported_grant_type");
}
