# agent-sign-in Specification

## Purpose
TBD - created by archiving change mcp-sign-in. Update Purpose after archive.

## Requirements

### Requirement: Agents find how to sign in from the server's address
The server SHALL publish OAuth protected-resource metadata (`/.well-known/oauth-protected-resource` and `/.well-known/oauth-protected-resource/mcp`) naming `<address>/mcp` and the server as its authorization server, and authorization-server metadata (`/.well-known/oauth-authorization-server`) with its authorize, token and registration endpoints, the `authorization_code` grant, PKCE `S256` and public clients (`none`). The address SHALL be the one the client used (its host, or a proxy's forwarded host and protocol). `POST /mcp` without a valid token SHALL answer `401` with `WWW-Authenticate: Bearer resource_metadata="<address>/.well-known/oauth-protected-resource/mcp"`.

#### Scenario: An agent given only the address
- **WHEN** an agent posts to `/mcp` with no token
- **THEN** it gets `401` with a `WWW-Authenticate` header pointing to the metadata, and the metadata leads it to the server's endpoints

### Requirement: Agents register themselves
`POST /oauth/register` SHALL register a public client with its name and 1 to 10 redirect URIs, each `https`, `http` on `localhost`, `127.0.0.1` or `[::1]`, or an app's own scheme; script and file schemes and fragments SHALL be refused (`400 invalid_redirect_uri`). Clients that never got a token SHALL be dropped after a day.

#### Scenario: A redirect to another site over http
- **WHEN** an agent registers `http://evil.example/callback`
- **THEN** the server answers `400 invalid_redirect_uri`

### Requirement: The person connects an agent in the browser
`GET /oauth/authorize` SHALL check the client and that the redirect is one it registered (on this machine, any port), answering `400` itself otherwise. It SHALL require `response_type=code` and a PKCE `S256` challenge, telling the agent at its redirect otherwise, and SHALL send the browser to the web page `/connect-agent?request=<id>`; the request SHALL wait 10 minutes. Signed out, the page SHALL ask to sign in first. The page SHALL name the agent and SHALL let the account holder, from a signed-in app, choose who it acts as (them or one of their profiles), its level (`read`, `control`, `manage` for an owner or admin only, `full`) and its expiry (30, 90 or 365 days, or never), then **Connect** or **Cancel**. Connect SHALL send the browser back to the agent with a one-time code and its `state`; Cancel SHALL send it back with `error=access_denied`. A profile, or an API token, SHALL NOT approve.

#### Scenario: Connecting as a profile
- **WHEN** the holder picks their profile Zoé at Everyday use for 30 days and presses Connect
- **THEN** the agent gets a code, and the token it exchanges acts as Zoé at the `control` level for 30 days

#### Scenario: Cancel
- **WHEN** the person presses Cancel
- **THEN** the agent is sent `error=access_denied` with its `state`

### Requirement: The code becomes an API token once
`POST /oauth/token` (form-encoded, `grant_type=authorization_code`) SHALL accept a code once, within a minute, only from its client and redirect, and only with the `code_verifier` matching its challenge; the code SHALL be spent by any try. It SHALL answer `access_token` (an API token named after the client), `token_type: Bearer`, its `scope` and `expires_in` when it expires. Other grants SHALL get `unsupported_grant_type`: an expired connection signs in again.

#### Scenario: A code used twice
- **WHEN** an agent exchanges a code it already exchanged
- **THEN** the server answers `400 invalid_grant`

### Requirement: Connected agents are listed and revoked
A connected agent SHALL be an API token: listed on Agents & API with its name, level, expiry, last use and the profile it acts as, and revoked there by the account holder, its own or a profile's. A revoked token SHALL get `401` on `/mcp`, with the sign-in header.

#### Scenario: Revoking a profile's agent
- **WHEN** the holder revokes the agent connected as Zoé
- **THEN** its next call to `/mcp` gets `401`

### Requirement: Setups for each harness
Agents & API SHALL show, for the server's address, the setup of Claude Code (`claude mcp add --transport http lithium <address>/mcp`), Codex (`codex mcp add lithium --url <address>/mcp`, then `codex mcp login lithium`), Claude Desktop & claude.ai (a custom connector, which needs a public HTTPS address), Cursor and VS Code (an install link and the JSON), each copied with one press.

#### Scenario: Copying the Claude Code line
- **WHEN** the person presses copy next to Claude Code
- **THEN** the clipboard holds the command with this server's `/mcp` address
