## 1. Server: control tokens follow their person's apps

- [x] 1.1 `Apps` keeps followers (token session → user, connections); `tell_others` sends `app.report` to them too; `events.rs` registers a `control`/`manage`/`full` token's connection of a local account for its lifetime; `/events` docs say so (OpenAPI regenerated)
- [x] 1.2 `tests/it/apps.rs`: a control token gets the pushes (report, reply, close) and lists and commands the app; a read token and another person's control token get nothing and can't command it; one of two connections closing keeps the other following — `cargo nextest run -E 'test(/^apps::/)'`

## 2. Web

- [x] 2.1 `playHere` plays a station or radio sent alone (`lib/agentControl.ts`), with a vitest (`lib/agentControl.test.ts`)
- [x] 2.2 "Everyday use" says it's the one Home Assistant needs (`pages/settings/agents.tsx`)
- [x] 2.3 e2e: `agents.mjs` checks the hint and that the token's event connection hears the app's reports; `radio.mjs` plays a station on the open app through a control token — `node tests/e2e/run.mjs agents radio`

## 3. Home Assistant integration

- [x] 3.1 `integrations/home-assistant/custom_components/lithium`: manifest, config flow (address, token; unreachable, unknown token, look-only, already added; reauth), client, hub (event WebSocket with reconnects, speakers every 30 s)
- [x] 3.2 `media_player`: an entity per open app (added and removed with the app) and per DLNA TV or speaker; state, cover proxy, controls; browse and play; `shortcut:` note on apps-only entities
- [x] 3.3 pytest against a stubbed Lithium (`tests/`, `requirements_test.txt`): config flow, state from reports, live updates and removal, reconnect, commands, refusal, browse, play on app and speaker — `python -m pytest`
- [x] 3.4 `hacs.json`, README (install, setup, the apps-only note); CI job `home-assistant` in `lithium-ci.yml` (main and env/production), `docs/RELEASING.md`

## 4. Docs

- [x] 4.1 `apps/site/src/content/docs/home-assistant.md` (Build on it); linked from the docs index, the tokens and API pages (`app.report` for tokens) and the features catalog — `pnpm --filter site test`
