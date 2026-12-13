use crate::common;

use axum::Router;
use axum::body::Body;
use axum::http::{Method, Request, StatusCode};
use common::{call, json, setup_owner};
use lithium_server::{AppState, build_router};
use serde_json::{Value, json};
use tempfile::TempDir;

/// A server with remote access on loopback (also used by `linked`).
pub struct Server {
    pub app: Router,
    pub state: AppState,
    pub token: String,
    _dir: TempDir,
}

impl Server {
    /// A server named `name` with remote access on loopback, no relays.
    pub async fn start(name: &str) -> Self {
        let (mut state, dir) = common::state().await;
        state.remote_network.offline = true;
        let app = build_router(state.clone(), None);
        state.remote.set_app(app.clone());
        let token = setup_owner(&app).await;
        let server = Self {
            app,
            state,
            token,
            _dir: dir,
        };
        assert_eq!(
            server
                .send(
                    Method::PUT,
                    "/api/v1/settings/remote",
                    Some(json!({ "enabled": true }))
                )
                .await
                .0,
            StatusCode::OK
        );
        assert_eq!(
            server
                .send(
                    Method::PUT,
                    "/api/v1/settings/server",
                    Some(json!({ "name": name }))
                )
                .await
                .0,
            StatusCode::OK
        );
        server
    }

    pub async fn send(
        &self,
        method: Method,
        uri: &str,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        let response = call(&self.app, method, uri, Some(&self.token), body).await;
        let status = response.status();
        (
            status,
            serde_json::from_str(&common::text(response).await).unwrap_or(Value::Null),
        )
    }

    /// Lets this server dial `other` directly (no address lookup offline).
    pub async fn knows(&self, other: &Server) {
        self.state
            .remote
            .remember(other.state.remote.addr().await.unwrap());
    }

    async fn invite(&self, role: &str, libraries: Vec<i64>) -> String {
        let (status, invite) = self
            .send(
                Method::POST,
                "/api/v1/invites",
                Some(json!({ "role": role, "library_ids": libraries })),
            )
            .await;
        assert_eq!(status, StatusCode::CREATED, "{invite}");
        invite["friend_link"].as_str().unwrap().to_owned()
    }
}

#[tokio::test]
async fn a_friend_server_redeems_an_invite_and_uses_its_token() {
    let den = Server::start("Den").await;
    let home = Server::start("Adam's").await;
    home.knows(&den).await;
    let movies = tempfile::tempdir().unwrap();
    let (_, library) = den
        .send(
            Method::POST,
            "/api/v1/libraries",
            Some(json!({ "name": "Movies", "kind": "movies", "folders": [movies.path()] })),
        )
        .await;
    let (_, _private) = den
        .send(
            Method::POST,
            "/api/v1/libraries",
            Some(json!({ "name": "Private", "kind": "other", "folders": [movies.path()] })),
        )
        .await;

    let link = den
        .invite("user", vec![library["id"].as_i64().unwrap()])
        .await;
    assert!(
        link.starts_with(&format!(
            "lithium://join/{}/inv_",
            den.state.identity.public_key
        )),
        "{link}"
    );

    let (status, connection) = home
        .send(
            Method::POST,
            "/api/v1/connections",
            Some(json!({ "link": link })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{connection}");
    assert_eq!(connection["server_name"], "Den");
    assert_eq!(connection["status"], "active");
    let token = connection["token"].as_str().unwrap().to_owned();

    // Den now has a remote account for the home server's owner, with only the invited library.
    let (_, users) = den.send(Method::GET, "/api/v1/users", None).await;
    let friend = users
        .as_array()
        .unwrap()
        .iter()
        .find(|u| u["kind"] == "remote")
        .expect("remote user")
        .clone();
    assert_eq!(friend["home_name"], "Adam's");
    let den_id = lithium_server::remote::node_id(&den.state.identity.public_key).unwrap();
    let libraries = Request::get("/api/v1/libraries")
        .header("authorization", format!("Bearer {token}"))
        .body(Body::empty())
        .unwrap();
    let response = home.state.remote.request(den_id, libraries).await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let bytes = axum::body::to_bytes(Body::new(response.into_body()), 1 << 20)
        .await
        .unwrap();
    let seen: Value = serde_json::from_slice(&bytes).unwrap();
    let names: Vec<&str> = seen
        .as_array()
        .unwrap()
        .iter()
        .map(|l| l["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["Movies"], "only the invited library");

    // Same link again: used.
    let (status, _) = home
        .send(
            Method::POST,
            "/api/v1/connections",
            Some(json!({ "link": link })),
        )
        .await;
    assert_eq!(status, StatusCode::CONFLICT);

    // A rename at home reaches Den on the next check.
    home.send(
        Method::PATCH,
        "/api/v1/me",
        Some(json!({ "display_name": "Adam B" })),
    )
    .await;
    let id = connection["id"].as_i64().unwrap();
    let (_, checked) = home
        .send(
            Method::POST,
            &format!("/api/v1/connections/{id}/check"),
            None,
        )
        .await;
    assert_eq!(checked["status"], "active", "{checked}");
    let (_, friend_now) = den
        .send(
            Method::GET,
            &format!("/api/v1/users/{}", friend["id"]),
            None,
        )
        .await;
    assert_eq!(friend_now["display_name"], "Adam B");

    // Den's owner removes the friend: the next check says revoked.
    assert_eq!(
        den.send(
            Method::DELETE,
            &format!("/api/v1/users/{}", friend["id"]),
            None
        )
        .await
        .0,
        StatusCode::NO_CONTENT
    );
    let (_, checked) = home
        .send(
            Method::POST,
            &format!("/api/v1/connections/{id}/check"),
            None,
        )
        .await;
    assert_eq!(checked["status"], "revoked");

    assert_eq!(
        home.send(Method::DELETE, &format!("/api/v1/connections/{id}"), None)
            .await
            .0,
        StatusCode::NO_CONTENT
    );
    let (_, list) = home.send(Method::GET, "/api/v1/connections", None).await;
    assert_eq!(list, json!([]));
}

#[tokio::test]
async fn redemption_needs_iroh_a_user_invite_and_a_valid_link() {
    let den = Server::start("Den").await;
    let home = Server::start("Home").await;
    home.knows(&den).await;

    // Over plain HTTP, the caller's server key is unknown.
    let join = json!({ "code": "inv_x", "uid": "0f8e2c4a-1b2c-4d3e-8f90-123456789abc", "display_name": "X", "home_name": "Y" });
    let response = call(
        &den.app,
        Method::POST,
        "/api/v1/federation/join",
        None,
        Some(join),
    )
    .await;
    assert_eq!(response.status(), StatusCode::FORBIDDEN);

    let admin_link = den.invite("admin", vec![]).await;
    let (status, problem) = home
        .send(
            Method::POST,
            "/api/v1/connections",
            Some(json!({ "link": admin_link })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{problem}");
    assert!(
        problem["detail"]
            .as_str()
            .unwrap()
            .contains("management rights"),
        "{problem}"
    );

    let unknown = format!("lithium://join/{}/inv_nope", den.state.identity.public_key);
    let (status, _) = home
        .send(
            Method::POST,
            "/api/v1/connections",
            Some(json!({ "link": unknown })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = home
        .send(
            Method::POST,
            "/api/v1/connections",
            Some(json!({ "link": "https://den/join/inv_a" })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let own = home.invite("user", vec![]).await;
    let (status, problem) = home
        .send(
            Method::POST,
            "/api/v1/connections",
            Some(json!({ "link": own })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{problem}");
    assert_eq!(
        json(
            call(
                &home.app,
                Method::GET,
                "/api/v1/connections",
                Some(&home.token),
                None
            )
            .await
        )
        .await,
        json!([])
    );
}
