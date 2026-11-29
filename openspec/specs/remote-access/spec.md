# remote-access Specification

## Purpose
TBD - created by archiving change add-remote-access. Update Purpose after archive.

## Requirements

### Requirement: Reachable by key
When remote access is on, the server SHALL accept iroh connections on ALPN `lithium/1`, authenticated as its server key. It SHALL use hole punching, the configured relays (n0's by default), and router port mapping when available.

#### Scenario: Dial by key
- **WHEN** an app dials the server's key from another network
- **THEN** it reaches the server without port forwarding

### Requirement: API over iroh
Every HTTP API endpoint SHALL be reachable over iroh with the same authentication as on the LAN. Requests over iroh SHALL carry the calling node's verified key for server-to-server features.

#### Scenario: Health over iroh
- **WHEN** a client sends `GET /api/v1/health` over an iroh stream
- **THEN** it gets the same answer as over HTTP

#### Scenario: Auth unchanged
- **WHEN** a client calls `/api/v1/me` over iroh without a token
- **THEN** it gets `401`

### Requirement: Remote access settings
Admins SHALL see the remote access status (on or off, node ID, relay, direct addresses, errors), turn it off and on, and set a custom relay URL. Turning it off SHALL stop accepting iroh connections.

#### Scenario: Turn off
- **WHEN** an admin turns remote access off
- **THEN** iroh connections are refused, and the status says it's off
