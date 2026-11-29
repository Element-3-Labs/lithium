//! The versioned HTTP API under `/api/v1`.

mod health;

use axum::Router;
use axum::http::header;
use axum::routing::{any, get};
use utoipa::OpenApi;
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;

use crate::AppState;
use crate::error::ApiError;

pub const PREFIX: &str = "/api/v1";

#[derive(OpenApi)]
#[openapi(
    info(title = "Lithium API", description = "API of lithium-server."),
    paths(openapi_json),
    tags((name = "system", description = "Server status and API description"))
)]
struct ApiDoc;

/// The OpenAPI 3.1 document describing this API.
#[utoipa::path(
    get,
    path = "/api/v1/openapi.json",
    tag = "system",
    responses((status = 200, description = "OpenAPI 3.1 document", content_type = "application/json"))
)]
#[allow(dead_code)] // Documentation only; the route is served by a closure in `router`.
fn openapi_json() {}

/// Builds the API router; routes and their OpenAPI documentation are registered together.
pub fn router() -> Router<AppState> {
    let (router, doc) = OpenApiRouter::with_openapi(ApiDoc::openapi())
        .nest(
            PREFIX,
            OpenApiRouter::new()
                .routes(routes!(health::health))
                .routes(routes!(crate::events::events)),
        )
        .split_for_parts();

    let json = doc.to_json().expect("OpenAPI document serializes");
    router
        .route(
            "/api/v1/openapi.json",
            get(move || async move { ([(header::CONTENT_TYPE, "application/json")], json) }),
        )
        // Unknown API paths get a problem-details 404, never the web UI.
        .route("/api", any(not_found))
        .route("/api/{*rest}", any(not_found))
}

async fn not_found() -> ApiError {
    ApiError::NotFound
}
