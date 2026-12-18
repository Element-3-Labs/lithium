## Context

`/mcp` takes bearer API tokens made by hand. MCP clients implement the MCP authorization spec (OAuth 2.1: RFC 9728 resource metadata, RFC 8414 server metadata, RFC 7591 registration, PKCE). The web UI is served by the server itself, so the consent page can be a web page using the browser's existing sign-in.

## Goals / Non-Goals

**Goals:** a harness connects from the address alone, with a browser sign-in; the person picks profile, level and expiry; connections are ordinary, revocable API tokens.

**Non-Goals:** refresh tokens, token rotation, reaching servers only reachable through remote access (no address), OpenID Connect.

## Decisions

- **The issued token is an API token** (`auth::create_api_token`), so scopes, expiry, revocation and the Agents & API list all apply unchanged. Alternative (short access tokens and refresh tokens) needs a second token kind; kept as a `shortcut:`.
- **The consent page is the web UI** (`/connect-agent`), reached by a redirect from `/oauth/authorize` with a server-side request id: the authorize parameters are checked once, server-side, and the page only shows the agent's name and approves or denies through three `/api/v1/oauth/requests/{id}` operations that need a signed-in device (`tokens::from_device`), like making a token.
- **Codes and requests live in SQLite** (`oauth_requests`, `oauth_codes`, hashed codes), pruned on each write; a code is deleted by the first exchange, valid or not.
- **Loopback redirects match on any port** (RFC 8252), since harnesses listen on a random port.
- **`scope` and `resource` from the client are accepted and ignored**: the person chooses the level, and the token only works on this server.
- **The address** comes from `Host` (or `X-Forwarded-Host` / `X-Forwarded-Proto` behind a proxy). It is only echoed to the asking client.
- **The `WWW-Authenticate` header** is added by a layer on the `/mcp` route to any `401`, leaving `require_auth` unchanged.

## Risks / Trade-offs

- Open registration could fill the clients table → names capped, 10 URIs at most, unused clients dropped after a day.
- A long-lived token on the harness's machine → the person picks its expiry and can revoke it on Agents & API.
