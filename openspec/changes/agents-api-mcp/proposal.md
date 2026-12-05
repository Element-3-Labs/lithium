## Why

People want AI agents to use Lithium for them: find and play titles, build playlists, ask for movies, check downloads, and drive the app open on their TV or computer. The server's API covers all of it, but there is no token an agent can safely hold (sessions carry all of a person's rights), no MCP endpoint, and no way to command a running app.

## What Changes

- **API tokens**: each person makes named tokens in Settings → Agents & API, with a level (`read`, `control`, `full`) and an expiry, shown once and revocable. A token acts as its person within its level; the server checks the level once for every request, REST and MCP alike. Tokens can't make tokens and aren't listed as devices.
- **MCP endpoint** `POST /mcp` (Streamable HTTP, stateless, JSON): about 25 tools — search, titles, libraries, home, playlists, requests, wanted, downloads, scans, server status, the open apps — plus `api_operations` and `api_call` for every documented API operation. Every tool calls the API with the caller's token.
- **Agent control of open apps**: apps report what they show (page, what's open and plays, available actions) on their event connection; `GET /apps` lists them and `POST /apps/{id}/command` makes one navigate, run a command in words (like voice), control the player, or run a listed action, answering how it went. People command their own apps; the owner and admins those of every local account (signed in or with a `full` token). A chip tells the person an agent is at work, with Stop; each device can turn agent control off.

## Capabilities

### New Capabilities
- `agents`: API tokens and scopes, the MCP endpoint, agent control of open apps.

### Modified Capabilities

## Impact

Server: `auth.rs`, migration 0065, `api/tokens.rs`, `api/apps.rs`, `events.rs`, `mcp.rs`, `api/mod.rs`. Web: `lib/agentControl.ts`, `lib/events.ts`, `lib/voice.ts`, `components/AgentControl.tsx`, `pages/settings/agents.tsx`, the devices page, settings nav, palette. Generated API client. Apple TV isn't covered yet.
