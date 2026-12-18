## 1. Server

- [x] 1.1 Migration `0117_oauth.sql`: `oauth_clients`, `oauth_requests`, `oauth_codes`
- [x] 1.2 `oauth.rs`: metadata, registration, authorize, token, and the consent operations (request, approve, deny)
- [x] 1.3 `/mcp` answers `401` with `WWW-Authenticate` (route layer)
- [x] 1.4 Agents & API lists and revokes the holder's profiles' tokens, with the profile's name
- [x] 1.5 Integration tests `tests/it/oauth.rs`; unit tests for redirects and the address
- [x] 1.6 API client regenerated

## 2. Web

- [x] 2.1 `pages/connect-agent.tsx`: the agent's name, Act as, level, expiry, Connect and Cancel
- [x] 2.2 `pages/settings/agents.tsx`: Connect an agent with the five setups; the profile on token rows

## 3. Website

- [x] 3.1 `docs/mcp.md`: connecting with sign-in, per harness
- [x] 3.2 Catalog entry and the agents feature page point

## 4. Checks

- [x] 4.1 e2e `apps/web/tests/e2e/mcp-sign-in.mjs`, registered in `run.mjs` and `coverage.ts`
- [x] 4.2 AGENTS.md checks
