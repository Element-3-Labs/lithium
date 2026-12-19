# Tasks

## 1. Server

- [x] 1.1 `src/usage.rs`: payload, device buckets from session names, last-sent day, schedule, env switches (`LITHIUM_USAGE`, `LITHIUM_USAGE_URL`, `LITHIUM_USAGE_DELAY`). Verify: unit tests for buckets.
- [x] 1.2 `GET/PUT /api/v1/server/usage` (admin): `{enabled, last_sent, preview}`. Regenerate the api client.
- [x] 1.3 Integration tests `tests/it/usage.rs`: payload shape and buckets, no identifiers, first-of-week/month across days, once a day, off switches, admin-only.

## 2. Relay

- [x] 2.1 Generalize `functions/lib/limit.ts` (name + limit); `functions/api/usage.ts`; `POSTHOG_USAGE_KEY` in `Env`. Verify: `apps/site/tests/usage.test.ts` (validation, forwarded body, limit), `tests/limit.test.ts`.

## 3. Web

- [x] 3.1 "Usage count" card in Server settings: switch, what's sent, "See what's sent" dialog. Verify: e2e `apps/web/tests/e2e/usage-count.mjs` in Chrome, and `server-settings.mjs`.
- [x] 3.2 The e2e runner sets `LITHIUM_USAGE=off` for every other script.

## 4. Website and docs

- [x] 4.1 `docs/networking.md`, `legal/privacy.md`, the catalog (`Anonymous usage count`, `No account, no tracking`), `features/server.yaml`, `docs/RELEASING.md` (the demo server sets `LITHIUM_USAGE=off`), `legal/cookies.md`, `docs/configuration.md`. Coverage entry for the e2e script.
