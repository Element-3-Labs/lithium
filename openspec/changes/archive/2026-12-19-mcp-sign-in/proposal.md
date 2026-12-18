# Proposal

## Why

Agents reach Lithium through `/mcp` only with an API token the person makes on Agents & API and pastes into the harness's config. Harnesses (Claude Code, Codex, Cursor, VS Code, Claude Desktop and claude.ai) all support the MCP sign-in: give them the server's address, a browser opens, the person signs in, done. Lithium should work that way, and nothing should connect without the person signing in.

## What Changes

- The server speaks the MCP authorization flow (OAuth 2.1): protected-resource and authorization-server metadata, dynamic client registration, `/oauth/authorize` with PKCE S256, and `/oauth/token` giving an API token.
- `/mcp` without a valid token answers `401` with `WWW-Authenticate: Bearer resource_metadata=…`.
- A new web page, `/connect-agent`, names the agent asking. The signed-in account holder chooses who it acts as (them or one of their profiles), its level and its expiry, then connects or cancels.
- Agents & API gets **Connect an agent**: the setup for Claude Code, Codex, Claude Desktop & claude.ai, Cursor and VS Code, from the server's address.
- A connected agent is an API token: listed on Agents & API (with its profile) and revoked there. Tokens of the holder's profiles are listed and revocable by the holder.

## Capabilities

### New Capabilities
- `agent-sign-in`: agents connect to a server through the browser, from its address, as the person and profile chosen.

### Modified Capabilities

## Impact

- Server: new `oauth.rs` (public routes and three `/api/v1/oauth/requests/{id}` operations), migration `0117_oauth.sql`, `/mcp` route layer, `api/tokens.rs` (profiles' tokens).
- Web: `pages/connect-agent.tsx`, `pages/settings/agents.tsx`.
- Website: `docs/mcp.md`, catalog entry, agents feature page.
- e2e: `apps/web/tests/e2e/mcp-sign-in.mjs`.
