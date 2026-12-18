# Tasks

## 1. Server

- [x] 1.1 Policy `api/assistant_admin.rs`: groups, never list, checks, `decide`; unit tests (every OpenAPI write placed; decisions table) pass
- [x] 1.2 Admins' assistant gets the MCP tools with `summary`; changes run, wait as `apply` actions or are refused; 16 rounds for admins; admin system prompt
- [x] 1.3 `admin_groups` in the assistant settings (default all) and `POST /assistant/apply` (admins, checked again); admin mark and scope rule
- [x] 1.4 `tests/it/assistant.rs` `an_admins_assistant_runs_the_server_and_waits_for_apply` passes; API client regenerated

## 2. Apps

- [x] 2.1 `packages/core`: `apply` label, `isChange`, `changeDetails`, `applyChange`; `tests/assistant.test.ts` passes
- [x] 2.2 Web: the change card in the assistant panel; the eight switches on Server settings › AI models; typecheck passes
- [x] 2.3 Apple TV: the change card; typecheck passes

## 3. Website and e2e

- [x] 3.1 Catalog entry "Runs your server for you", a point on the agents page, a section in `docs/mcp.md`
- [x] 3.2 e2e `apps/web/tests/e2e/assistant-admin.mjs` (registered in `run.mjs` and `coverage.ts`) passes in Chrome, with `assistant` and `assistant-answers`
