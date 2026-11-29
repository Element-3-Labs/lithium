# Design: add-server-core

## Context

`crates/lithium-server` is a stub binary in a Cargo workspace (edition 2024, local toolchain Rust 1.98). There is no existing code to reuse. See proposal.md for motivation and specs/ for the required behavior. Later changes (auth, libraries, streaming, the desktop sidecar) build on these choices, so module boundaries and state handling matter more than features here.

## Goals / Non-Goals

**Goals:**
- One `AppState` and one `Router` builder that later changes extend by adding modules, without touching startup code.
- Integration tests that run the real router against a temp data directory, with no network ports, except for the WebSocket tests.
- A small dependency set; every dependency is one the PRD stack already plans to use.

**Non-Goals:**
- A multi-crate split. One crate with modules is enough until a second binary or a large subsystem (torrent, transcode) needs isolation.
- Compile-time-checked SQL (see Decisions).

## Decisions

### D1. Library + binary in one crate
`src/lib.rs` exposes `Config`, `AppState`, `build_router(state) -> Router` and `run(config)`. `src/main.rs` only parses CLI/env, sets up logging and calls `run`. Tests use `build_router` with `tower::ServiceExt::oneshot`.
*Alternative:* binary only, tested through a spawned process. Slower and flaky; rejected.

Module layout:
```
src/
  main.rs        # CLI entry
  lib.rs         # run(), build_router()
  config.rs      # defaults + file + env + flags → Config
  db.rs          # pool, pragmas, migrations, identity
  error.rs       # ApiError → problem+json
  api/mod.rs     # /api/v1 router, OpenAPI doc, fallback 404
  api/health.rs
  events.rs      # EventBus + /api/v1/events WS handler
  ui.rs          # static files + SPA fallback
migrations/0001_init.sql
```

### D2. Configuration layering: clap (flags + env) over a TOML file over defaults
`clap` (derive, `env` feature) reads each setting from flag or `LITHIUM_*` variable as an `Option<T>`. A `serde` struct with `#[serde(deny_unknown_fields)]` reads the optional TOML file. The merge is `flag/env ?? file ?? default`, one line per field. The data directory is resolved first, because the default config file lives in it.
*Alternative:* `figment` or `config` crates. They add a dependency and indirection for about six fields; rejected for now (ponytail). Revisit if settings grow large. Most future settings will live in the database anyway, edited from the UI.

Settings: `data_dir`, `host` (default `0.0.0.0`), `port` (default `8730`), `ui_dir` (default none), `log` (env-filter string, default `info`), `log_format` (`pretty` | `json`). `--config <path>` / `LITHIUM_CONFIG` selects another config file.

Port **8730** does not collide with Plex (32400), Jellyfin (8096) or the *arr apps (7878, 8989, 8686).

### D3. SQLite via sqlx, runtime-checked queries, embedded migrations
`sqlx` with the `sqlite` and `runtime-tokio` features. Pool options: `create_if_missing`, `journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5s`, `synchronous=NORMAL`. Migrations are embedded with `sqlx::migrate!()`; sqlx applies each in a transaction and records it in `_sqlx_migrations`.
`0001_init.sql` creates `server_identity (id TEXT PRIMARY KEY CHECK (id = 'self'), server_id TEXT NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL)`. A single-row table is clearer than a generic key/value store. Identity is inserted on first start (`INSERT … ON CONFLICT DO NOTHING`, then `SELECT`).
*Compile-time checking (`query!`) rejected for now:* it needs `DATABASE_URL` or a committed `.sqlx` cache plus `sqlx-cli` in CI and for every contributor. The schema is tiny and every query is covered by tests. Revisit when the schema grows (the library change).

### D4. API errors as RFC 9457 problem details
One `ApiError` enum (`NotFound`, `BadRequest(String)`, `Unavailable`, `Internal(anyhow::Error)`) implements `IntoResponse`. `Internal` logs the full error chain with `tracing::error!` and returns a generic `detail`. Handlers return `Result<Json<T>, ApiError>`. `type` is `about:blank` for now; specific type URIs can be added when clients need them.

### D5. OpenAPI 3.1 with utoipa
`utoipa` 5 (OpenAPI 3.1) with `#[utoipa::path]` on handlers and `#[derive(ToSchema)]` on DTOs. The doc is assembled with `utoipa-axum`'s `OpenApiRouter`, so routes and documentation are registered together and cannot drift. It is served as JSON at `/api/v1/openapi.json`. No Swagger UI is bundled; the web UI or external tools can render the spec.
*Test:* a test asserts every route registered on the router appears in the document, and snapshots the health schema.

### D6. Event bus = `tokio::sync::broadcast`
`EventBus { tx: broadcast::Sender<Event> }` with capacity 1024, held in `AppState`. `Event { type: String, data: serde_json::Value }` is serialized once per publish (`Arc<str>`), not once per client. Each WS connection has a task that sends `hello` and then forwards from its own receiver. On `RecvError::Lagged` the server closes the socket with code 1013 (try again later), which meets the slow-client requirement for free. The server pings every 30 s; a connection with no pong for 60 s is closed. Client messages are ignored for now (they're reserved for subscriptions later).
*Alternative:* Server-Sent Events. Simpler, but the PRD and clients will need bidirectional messages later (playback session updates); rejected.

### D7. Web UI hosting with tower-http `ServeDir`
If `ui_dir/index.html` exists: `ServeDir::new(ui_dir).fallback(spa_fallback)`. The fallback serves `index.html` for extension-less paths and `404` otherwise. The fallback service is mounted as the router's fallback after `/api` is nested; `/api/*` unknown paths hit the API's own 404 handler first (D4). Without a UI, the fallback returns the plain-text "Web UI not installed" 404.
Embedding the UI in the binary (`rust-embed`) is left to the packaging change; the behavior in the specs does not change.

### D8. Logging and shutdown
`tracing-subscriber` with `EnvFilter` (from `log`), `fmt` layer pretty or `.json()`. `tower-http::TraceLayer` logs method, path, status, latency. Shutdown: `axum::serve(...).with_graceful_shutdown(signal)` where `signal` waits for Ctrl+C or SIGTERM (`tokio::signal::unix` behind `cfg(unix)`). A 10 s `tokio::time::timeout` wraps the drain, then `pool.close().await`.

### D9. CI
`.github/workflows/ci.yml` on push to `main` and on pull requests: `dtolnay/rust-toolchain@stable` (with `rustfmt`, `clippy`), `Swatinem/rust-cache`, then `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`. One job on `ubuntu-latest`; a macOS/Windows matrix is added when platform-specific code arrives. `rust-toolchain.toml` pins `stable` with `rustfmt` and `clippy`, and the workspace declares `rust-version = "1.85"` (the minimum for edition 2024).

## Risks / Trade-offs

- [Unauthenticated API and event stream bound to `0.0.0.0`] → Acceptable while they expose only health/version/identity. `add-auth-users` must protect `/api/v1/events` and every new endpoint by default (deny unless marked public).
- [Runtime-checked SQL can break at runtime] → Every query has an integration test. Revisit `query!` + offline cache when the schema grows.
- [Broadcast capacity 1024 may be too small for scan bursts] → Lagging clients are disconnected and reconnect. Batch high-volume events (progress) at the source in later changes.
- [Hostname as default server name may be ugly (e.g. `MacBook-Pro-3.local`, `mac.home`)] → Keep only the first hostname label. The name becomes editable in the first-run wizard (`add-web-ui-shell`).

## Migration Plan

New service, nothing to migrate. Rollback means reverting the change. Databases created by this version contain only `server_identity` plus the sqlx migration table, and later migrations build on them.
