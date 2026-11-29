# Proposal: add-server-core

## Why

Every M1 feature (auth, libraries, metadata, streaming, web UI) needs a running `lithium-server` to plug into. Right now `crates/lithium-server` only prints its version. This change builds the foundation: process lifecycle, configuration, storage, a versioned and documented API, a real-time event channel, web UI hosting, and CI. The next changes then only add features.

Implements the foundation for PRD **FR-1** (API, events), **FR-13** (client API) and **§11.1** (server stack), and supports **G7** (simple defaults, zero required configuration).

## What Changes

- The server starts with **zero configuration**: defaults for port, bind address, and a per-OS data directory. Optional overrides come from a TOML file, `LITHIUM_*` environment variables and CLI flags, in increasing order of precedence.
- A **persistent data directory** holds the SQLite database (WAL mode, schema migrations applied on start) and the config file. The server gets a **stable server identity** (UUID + display name) on first start.
- A **versioned HTTP API** under `/api/v1`:
  - `GET /api/v1/health`: status, version, server identity.
  - `GET /api/v1/openapi.json`: OpenAPI 3.1 document generated from code.
  - Standard error responses (RFC 9457 `application/problem+json`) for unknown API routes and failures.
- A **WebSocket event stream** at `/api/v1/events`. It sends a `hello` message on connect and broadcasts JSON events from server components. No component publishes events yet beyond `hello`.
- **Web UI hosting**: serves a static web UI build from a configurable directory, with SPA fallback to `index.html`. It never shadows `/api/*`.
- **Structured logging** (human-readable or JSON, level from env/flag) and **graceful shutdown** on SIGINT/SIGTERM.
- **CI**: a GitHub Actions workflow that runs `cargo fmt --check`, `cargo clippy -D warnings` and `cargo test` on pushes and pull requests.

## Non-goals

- Authentication, users and permissions (next change: `add-auth-users`). Until then the API exposes no sensitive data.
- Libraries, scanning, metadata, streaming, downloads.
- The web UI itself (`add-web-ui-shell`). This change only hosts a build.
- TLS, mDNS discovery, iroh remote access.
- File-based log output and log viewing in the UI.
- Packaging (Docker image, installers, embedding the UI into the binary).

## Capabilities

### New Capabilities
- `server-runtime`: startup, layered configuration, data directory, server identity, persistent storage with migrations, logging, graceful shutdown.
- `server-api`: the versioned `/api/v1` surface: health, OpenAPI document, error format, WebSocket event stream.
- `web-ui-hosting`: serving the web UI build with SPA fallback, alongside the API.

### Modified Capabilities
_None — no existing specs._

## Impact

- **Code:** `crates/lithium-server` becomes a library + binary (modules for config, db, api, events, ui hosting), with integration tests under `crates/lithium-server/tests/`.
- **Dependencies (Rust):** tokio, axum (with ws), tower-http, sqlx (sqlite), utoipa, serde/serde_json, toml, clap, tracing/tracing-subscriber, uuid, dirs, thiserror/anyhow; dev: reqwest or tower test utilities, tokio-tungstenite, tempfile.
- **Repo:** `.github/workflows/ci.yml`, `rust-toolchain.toml`.
- **Runtime:** default listen on `0.0.0.0:8730`. Creates the data directory on first start.
