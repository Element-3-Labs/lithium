# server-runtime Specification

## Purpose
Defines how lithium-server starts, finds its configuration and data, keeps persistent state and identity, logs, and shuts down, so it runs with zero required configuration.

## Requirements

### Requirement: Zero-configuration startup
The server SHALL start with no configuration file, environment variables or flags. It SHALL use these defaults: bind address `0.0.0.0`, port `8730`, and a per-OS data directory (macOS `~/Library/Application Support/Lithium`, Linux `$XDG_DATA_HOME/lithium` or `~/.local/share/lithium`, Windows `%APPDATA%\Lithium`).

#### Scenario: First start without configuration
- **WHEN** the server starts and no config file, `LITHIUM_*` variable or flag is present
- **THEN** it listens on `0.0.0.0:8730`
- **AND** it creates the default data directory if it does not exist

### Requirement: Layered configuration
The server SHALL read settings from, in increasing order of precedence: built-in defaults, a TOML config file, `LITHIUM_*` environment variables, and command-line flags. The config file SHALL default to `lithium.toml` in the data directory and SHALL be optional. The configurable settings SHALL include at least: data directory, bind address, port, web UI directory, log level, log format, the path of the `ffprobe` program (default: `ffprobe` found on `PATH`), whether LAN discovery is enabled (default: on), the path of the `ffmpeg` program (default: `ffmpeg` on `PATH`), hardware acceleration (`auto` or `none`, default `auto`) and the maximum number of simultaneous conversions (default 4).

#### Scenario: Environment overrides file
- **WHEN** the config file sets `port = 9000` and `LITHIUM_PORT=9100` is set
- **THEN** the server listens on port 9100

#### Scenario: Flag overrides environment
- **WHEN** `LITHIUM_PORT=9100` is set and the server is started with `--port 9200`
- **THEN** the server listens on port 9200

#### Scenario: Invalid configuration
- **WHEN** the config file is not valid TOML or contains an unknown key or a value of the wrong type
- **THEN** the server exits with a non-zero status before listening
- **AND** it prints an error that names the file and the offending key or line

#### Scenario: Custom ffprobe
- **WHEN** the server is started with `--ffprobe /opt/ffmpeg/bin/ffprobe`
- **THEN** media information is read with that program

#### Scenario: Discovery off
- **WHEN** the server is started with `LITHIUM_DISCOVERY=false`
- **THEN** it does not advertise itself on the network

#### Scenario: Software encoding only
- **WHEN** the server is started with `LITHIUM_HARDWARE_ACCELERATION=none`
- **THEN** conversions use the software encoders

### Requirement: Persistent storage
The server SHALL store its state in a database file inside the data directory. On every start it SHALL apply pending schema migrations before accepting requests. A failed migration SHALL stop startup and leave the database unchanged.

#### Scenario: Fresh data directory
- **WHEN** the server starts with an empty data directory
- **THEN** it creates the database and applies all migrations

#### Scenario: Restart keeps state
- **WHEN** the server is stopped and started again with the same data directory
- **THEN** previously stored state is still present and no migration is applied twice

### Requirement: Stable server identity
On first start the server SHALL generate and persist:
- a unique server ID (UUID);
- a display name (default: the machine's hostname);
- an Ed25519 keypair, stored in `identity.key` in the data directory and readable only by its owner.

All three SHALL stay the same across restarts. The public key, shown as z-base-32, SHALL identify the server to other servers. A key file that cannot be read SHALL stop startup with an error rather than be replaced. The owner and admins SHALL be able to rename the server through `PUT /api/v1/settings/server`.

#### Scenario: Identity survives restart
- **WHEN** the server is restarted with the same data directory
- **THEN** it reports the same server ID and public key as before

#### Scenario: Different data directories
- **WHEN** two servers start with different data directories
- **THEN** they report different server IDs and public keys

#### Scenario: Corrupt key file
- **WHEN** `identity.key` exists but has the wrong size
- **THEN** startup fails with an error naming the file

### Requirement: Startup failures are explicit
If the server cannot bind its address, or cannot create or write its data directory, it SHALL exit with a non-zero status and an error message naming the cause (e.g. the address in use, or the path and permission problem).

#### Scenario: Port already in use
- **WHEN** another process already listens on the configured port
- **THEN** the server exits with a non-zero status and an error that names the address

### Requirement: Structured logging
The server SHALL write logs to standard output in a human-readable format by default, or as one JSON object per line when the log format is `json`. The log level SHALL be configurable (default `info`). Each HTTP request SHALL be logged with method, path, status and duration.

#### Scenario: JSON logs
- **WHEN** the server runs with log format `json` and receives a request
- **THEN** every log line is a valid JSON object, and one of them records the request's method, path, status and duration

### Requirement: Graceful shutdown
On SIGINT or SIGTERM (Ctrl+C on Windows) the server SHALL stop accepting new connections, let in-flight requests finish for up to 10 seconds, close the database cleanly, and exit with status 0.

#### Scenario: Shutdown during a request
- **WHEN** a shutdown signal arrives while a request is being processed
- **THEN** that request completes normally and the process then exits with status 0
