# lithium-server

The Lithium server: library, monitoring, torrent engine, streaming and API. Requirements: [PRD §5](../../docs/PRD.md#5-server-requirements-lithium-server).

## Run

```sh
cargo run -p lithium-server
```

No configuration is needed. The server listens on `0.0.0.0:8730` and stores its data in the per-OS data directory:

| OS | Data directory |
|---|---|
| macOS | `~/Library/Application Support/Lithium` |
| Linux | `$XDG_DATA_HOME/lithium` (default `~/.local/share/lithium`) |
| Windows | `%APPDATA%\Lithium` |

Check that it runs:

```sh
curl http://localhost:8730/api/v1/health
```

## Configuration

Every setting is optional. Sources, from lowest to highest precedence:

1. built-in defaults;
2. the config file: `lithium.toml` in the data directory, or the file given by `--config` / `LITHIUM_CONFIG`;
3. environment variables;
4. command-line flags.

| File key | Env variable | Flag | Default |
|---|---|---|---|
| `data_dir` | `LITHIUM_DATA_DIR` | `--data-dir` | per-OS directory (above) |
| `host` | `LITHIUM_HOST` | `--host` | `0.0.0.0` |
| `port` | `LITHIUM_PORT` | `--port` | `8730` |
| `ui_dir` | `LITHIUM_UI_DIR` | `--ui-dir` | none (web UI disabled) |
| `log` | `LITHIUM_LOG` | `--log` | `info` (an [env-filter](https://docs.rs/tracing-subscriber/latest/tracing_subscriber/filter/struct.EnvFilter.html) string) |
| `log_format` | `LITHIUM_LOG_FORMAT` | `--log-format` | `pretty` (or `json`) |
| — | `LITHIUM_CONFIG` | `--config` | `<data dir>/lithium.toml` |

Example `lithium.toml`:

```toml
port = 8731
log_format = "json"
```

Unknown keys and wrong value types are rejected at startup, with the file name and line.

## Endpoints

| Path | Description |
|---|---|
| `GET /api/v1/health` | Status, version, server ID and name. `503` when the database is unreachable. |
| `GET /api/v1/openapi.json` | OpenAPI 3.1 document for the whole API. |
| `GET /api/v1/events` | WebSocket event stream. The first message is `hello`; later messages are `{"type", "data"}`. |
| any other path | The web UI build from `ui_dir`, with single-page-app fallback. |

API errors use RFC 9457 problem details (`application/problem+json`).

## Development

```sh
cargo test -p lithium-server
cargo clippy --workspace --all-targets -- -D warnings
cargo fmt --all
```

Database migrations live in `migrations/` and are embedded in the binary. They apply automatically on start.
