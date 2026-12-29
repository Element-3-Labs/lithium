# server-api Specification

## Purpose
Defines the versioned HTTP and WebSocket API surface that the web UI and client apps use: health, a machine-readable API description, a uniform error format, and real-time events.

## Requirements

### Requirement: Versioned API prefix
All API endpoints SHALL live under `/api/v1` and SHALL exchange JSON (`application/json`) unless stated otherwise.

#### Scenario: Unknown API route
- **WHEN** a client requests `GET /api/v1/does-not-exist`
- **THEN** the server responds `404` with an error body in the standard error format

### Requirement: Health endpoint
`GET /api/v1/health` SHALL respond `200` with a JSON body containing:
- `status` (`"ok"`);
- `version` (server version);
- `server_id`;
- `server_name`;
- `public_key`.

It SHALL respond `503` with `status` `"degraded"` when the database is unreachable.

#### Scenario: Healthy server
- **WHEN** a client calls `GET /api/v1/health` on a running server
- **THEN** it receives `200` and a body with `status` `"ok"`, the server version, server ID, server name and public key

### Requirement: OpenAPI document
`GET /api/v1/openapi.json` SHALL return an OpenAPI 3.1 document that describes every `/api/v1` HTTP endpoint the server exposes, including request and response schemas.

#### Scenario: Document matches the API
- **WHEN** a client fetches `/api/v1/openapi.json`
- **THEN** the response is a valid OpenAPI 3.1 document
- **AND** it describes the health endpoint with its response schema

### Requirement: Standard error format
API errors SHALL use RFC 9457 problem details (`application/problem+json`) with at least `type`, `title` and `status`, plus `detail` when helpful. Internal errors SHALL respond `500` without leaking internal details (stack traces, SQL, file paths) in the body.

#### Scenario: Internal failure
- **WHEN** an API handler fails with an unexpected internal error
- **THEN** the client receives `500` with a problem-details body that contains no internal details
- **AND** the full error is written to the server log

### Requirement: Real-time event stream
The server SHALL accept WebSocket connections at `/api/v1/events`. On connect it SHALL send a `hello` message with the server version and server ID. It SHALL then deliver every server event to every connected client as a JSON text message of the form `{"type": <string>, "data": <object>}`. The server SHALL send pings so idle connections stay open. A client that cannot keep up SHALL NOT slow down other clients or the server; the server SHALL close that client's connection once its backlog exceeds a fixed limit, and the client is expected to reconnect.

#### Scenario: Hello on connect
- **WHEN** a client opens a WebSocket to `/api/v1/events`
- **THEN** the first message it receives is `{"type": "hello", "data": {"version": ..., "server_id": ...}}`

#### Scenario: Broadcast to all clients
- **WHEN** two clients are connected and the server publishes an event
- **THEN** both clients receive that event

#### Scenario: Slow client
- **WHEN** a connected client stops reading messages while events keep being published
- **THEN** other clients keep receiving events without delay

### Requirement: Cross-origin app requests
The API SHALL answer cross-origin requests from any origin for bearer-token calls, without allowing credentials, so the desktop app and web builds can use it. Cookies SHALL never be accepted cross-origin.

#### Scenario: Desktop app origin
- **WHEN** the desktop app at `tauri://localhost` calls `/api/v1/me` with a bearer token
- **THEN** the response carries `Access-Control-Allow-Origin: *`, and no allow-credentials header

### Requirement: Player logo
The server SHALL keep at most one logo for the full-screen player. Admins SHALL set it from a JPEG, PNG or WebP body of at most 10 MB, or remove it. The server SHALL cut its transparent margins, keep its shape and transparency, limit it to 512 px a side, and refuse a fully transparent picture. Anyone signed in SHALL get its address, its size and the colours taken from it (green and red too), or `null` when there is none.

#### Scenario: Set by an admin
- **WHEN** an admin sends a picture with transparent margins
- **THEN** everyone signed in gets the address and size of the picture without its margins

#### Scenario: Not an admin
- **WHEN** someone who isn't an admin sends or removes the logo
- **THEN** the server answers 403 and the logo stays
