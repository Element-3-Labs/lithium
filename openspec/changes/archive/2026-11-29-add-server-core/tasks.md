# Tasks

## 1. Toolchain and CI

- [x] 1.1 Add `rust-toolchain.toml` (stable, rustfmt, clippy) and `rust-version = "1.85"` to the workspace; verify `cargo check` passes
- [x] 1.2 Add `.github/workflows/ci.yml` (fmt check, clippy `-D warnings`, test) per design D9; verify the workflow runs green on push

## 2. Configuration and startup

- [x] 2.1 Split the crate into `lib.rs` + `main.rs`, add dependencies (tokio, axum, clap, serde, toml, dirs, anyhow, thiserror, tracing, tracing-subscriber); verify `cargo build` passes and `lithium-server --version` prints the version
- [x] 2.2 Implement `config.rs` (defaults, optional TOML with unknown-key rejection, `LITHIUM_*` env, flags, precedence per design D2) with unit tests covering defaults, file < env < flag, missing file, invalid TOML and unknown key; verify `cargo test config` passes
- [x] 2.3 Implement logging setup (pretty/json, env filter) and the HTTP request trace layer; verify manually that `LITHIUM_LOG_FORMAT=json` produces one JSON object per line including a request line
- [x] 2.4 Implement `run()` with bind errors and data-dir errors reported clearly (non-zero exit), and graceful shutdown with a 10 s drain; verify with an integration test that a port already in use returns an error naming the address, and manually that Ctrl+C exits with status 0

## 3. Storage and identity

- [x] 3.1 Add sqlx (sqlite, tokio), `db.rs` pool with WAL/foreign keys/busy timeout, and embedded migrations with `0001_init.sql` (`server_identity`); verify a test creates a fresh database in a temp dir and applies migrations
- [x] 3.2 Implement identity creation on first start (UUID + hostname without its domain) and loading on restart; verify tests cover: restart keeps the same ID, two data dirs get different IDs, migrations are not applied twice

## 4. API surface

- [x] 4.1 Implement `ApiError` → RFC 9457 problem+json and the `/api/v1` fallback 404; verify tests for the unknown API route (404 problem body) and that an internal error body contains no internal details
- [x] 4.2 Add utoipa/utoipa-axum, implement `GET /api/v1/health` (200 ok / 503 degraded) and `GET /api/v1/openapi.json`; verify tests for the healthy response fields, the degraded response with a closed pool, a valid 3.1 document, and that every registered route is documented

## 5. Event stream

- [x] 5.1 Implement `EventBus` (broadcast, capacity 1024) and the `/api/v1/events` WebSocket handler with hello, forwarding, 30 s ping and lag disconnect (design D6); verify integration tests over a real listener: hello on connect, broadcast reaches two clients, a lagging client is closed while another keeps receiving

## 6. Web UI hosting

- [x] 6.1 Implement `ui.rs` (ServeDir + SPA fallback + "Web UI not installed" 404) mounted after `/api`; verify tests with a temp UI dir: asset served with JS content type, `/libraries/42` returns index.html, `/assets/missing.js` returns 404, `/api/v1/unknown` returns the API 404, and no UI dir returns the plain-text 404 while health stays 200

## 7. Docs and integration check

- [x] 7.1 Document running the server, the config keys, env vars and flags in `crates/lithium-server/README.md`; verify that the documented commands run as written
- [x] 7.2 End-to-end check: `cargo run -p lithium-server` with an empty data dir, `curl /api/v1/health`, `curl /api/v1/openapi.json`, connect with a WebSocket client to `/api/v1/events`, restart and confirm the same `server_id`; verify `cargo fmt --check`, `cargo clippy -D warnings` and `cargo test` all pass
