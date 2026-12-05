## 1. Server

- [x] 1.1 Migration: `sessions.kind`, `scope`, `expires_at`; expiry rule for tokens
- [x] 1.2 `Scope` and the one scope check in `require_auth`; unit-tested
- [x] 1.3 `/me/tokens` list, create (once), revoke; devices exclude tokens
- [x] 1.4 `/apps` and `/apps/{id}/command`; app reports and replies on the event socket
- [x] 1.5 `POST /mcp`: initialize, ping, tools/list, tools/call; curated tools, `api_operations`, `api_call`
- [x] 1.6 Integration tests `tests/it/agents.rs`

## 2. Web

- [x] 2.1 `lib/agentControl.ts`: reports, runs commands, answers; unit-tested
- [x] 2.2 Agent chip with Stop; "Let agents control this app" on the devices page
- [x] 2.3 Settings → Agents & API: make, copy (with MCP setup), list, revoke; palette entry
- [x] 2.4 E2e `tests/e2e/agents.mjs` (Chrome, WebKit); API client regenerated
