## ADDED Requirements

### Requirement: API tokens with scopes
A signed-in person SHALL make, list and revoke API tokens (`/api/v1/me/tokens`), each with a name, a scope (`read`, `control` or `full`) and an expiry (1 to 3650 days, or never). The token SHALL be returned once, at creation. A token SHALL act as its person, limited to its scope: `read` allows GET requests only; `control` also allows playback, playlists, ratings, watched state, requests, casting and app commands; `full` allows all the person may do. A request outside the scope SHALL get `403` naming the scope. Tokens SHALL NOT make or revoke tokens, SHALL NOT be listed or signed out as devices, and SHALL stop working once revoked or expired (`401`).

#### Scenario: A read token tries to write
- **WHEN** a `read` token posts a new playlist
- **THEN** the server answers `403` saying the read scope doesn't allow it

#### Scenario: An expired token
- **WHEN** a token is used after its expiry
- **THEN** the server answers `401`

### Requirement: MCP endpoint
`POST /mcp` SHALL speak MCP over Streamable HTTP (JSON responses), authenticated with `Authorization: Bearer <token>` only. It SHALL offer tools for searching and reading titles and libraries, home rows, playlists, requests, the wanted list, downloads, scans, server status, the open apps, and `api_operations`/`api_call` for any documented API operation. Every tool SHALL act through the API with the caller's token, so its permissions and scope apply.

#### Scenario: A tool within the scope
- **WHEN** an agent with a `read` token calls `list_libraries`
- **THEN** it gets the libraries its person can see

#### Scenario: A tool outside the scope
- **WHEN** an agent with a `read` token calls `create_playlist` or `api_call` with a POST
- **THEN** the tool result is an error carrying the `403`

### Requirement: Agents command open apps
A signed-in app of a local account with agent control on SHALL report what it shows (page, what's open, what plays, the actions available) and run the commands sent to it: open a page, a command in words, a player control, or one of its listed actions, answering with the outcome and what it shows after. `GET /api/v1/apps` SHALL list the apps the request may command: its person's own, and for the owner and admins (signed in or with a `full` token) every local account's. `POST /api/v1/apps/{id}/command` SHALL return the app's answer, `404` for an app the request may not command, and `504` when the app doesn't answer within 10 seconds. While commands arrive, the app SHALL show that an agent is using it, with a way to stop; each device SHALL have a "Let agents control this app" setting, on by default.

#### Scenario: Opening a page in the app
- **WHEN** an agent sends `navigate` with `/search?q=sintel` to its person's open app
- **THEN** the app opens Search for "sintel", shows that an agent is at work, and the answer's report has the new page

#### Scenario: Someone else's app
- **WHEN** a user (not an admin) asks for the apps
- **THEN** only their own apps are listed, and commanding another person's app answers `404`
