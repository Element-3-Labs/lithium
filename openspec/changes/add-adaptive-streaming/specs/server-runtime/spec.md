# Spec Delta

## MODIFIED Requirements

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
