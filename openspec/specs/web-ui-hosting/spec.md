# web-ui-hosting Specification

## Purpose
Lets lithium-server serve the web UI build itself, so the UI needs no separate web server or Node runtime and works at the same address as the API.

## Requirements

### Requirement: Serve the web UI build
When a web UI directory is configured and contains `index.html`, the server SHALL serve its files at the root path with correct content types. `GET /` SHALL return `index.html`.

#### Scenario: Static asset
- **WHEN** the UI directory contains `assets/app.js` and a client requests `GET /assets/app.js`
- **THEN** the server responds `200` with that file and a JavaScript content type

### Requirement: Single-page app fallback
For a `GET` request to a non-API path that matches no file, the server SHALL respond with `index.html` (status `200`) when the path has no file extension, and `404` when it has one.

#### Scenario: Client-side route
- **WHEN** a client requests `GET /libraries/42`
- **THEN** the server responds `200` with the contents of `index.html`

#### Scenario: Missing asset
- **WHEN** a client requests `GET /assets/missing.js`
- **THEN** the server responds `404`

### Requirement: API is never shadowed
Paths under `/api/` SHALL always be handled by the API, never by the web UI files or the fallback.

#### Scenario: Unknown API path
- **WHEN** a client requests `GET /api/v1/unknown`
- **THEN** the response is the API's `404` problem-details error, not `index.html`

### Requirement: Missing web UI
When no web UI directory is configured, or it has no `index.html`, the server SHALL still start and serve the API. Non-API requests SHALL respond `404` with a short plain-text message saying the web UI is not installed.

#### Scenario: Server without UI build
- **WHEN** the server runs without a web UI directory and a client requests `GET /`
- **THEN** it responds `404` with a message saying the web UI is not installed
- **AND** `GET /api/v1/health` still responds `200`
