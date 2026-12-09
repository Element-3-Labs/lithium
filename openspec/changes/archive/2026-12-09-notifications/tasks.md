# Tasks

## 0. Before

- [x] 0.1 Archive the `system-notifications` change (`/opsx:archive system-notifications`).
  - Verify: `openspec list --specs` shows `system-notifications`, and `openspec validate notifications` passes.

## 1. Server: the catalog, the rule, settings and channels

- [x] 1.1 Migration `0067_notifications.sql` adds:
  - `users.notifications` (JSON, nullable);
  - `notification_channels`: id, user_id FK cascade, kind, name, config JSON, secret BLOB, session_id FK cascade nullable, enabled, overrides JSON, last_error, last_ok_at, created_at.
  - Verify: `cargo nextest run` passes (migrations run in every test).
- [x] 1.2 `src/notify/mod.rs` holds:
  - the catalog: 10 keys, each with whether it's admin only and its default, as in the spec;
  - `wants(prefs, channel, key, is_admin)`.
  - Verify: unit tests for the main switch off, one notification off, a channel override on or off winning, a channel turned off, admin-only refused to a user, and defaults when nothing is saved.
- [x] 1.3 `GET` and `PUT /me/notifications`, with unknown keys refused.
  - Verify: `tests/it/notifications.rs` (a new module in `tests/it/main.rs`) covers defaults, a saved change read back, `400` on an unknown key, and a user not seeing the admin keys.
- [x] 1.4 Channels API:
  - `GET` and `POST /me/channels`, `PATCH` and `DELETE /me/channels/{id}`;
  - validation per kind (required fields, http or https URLs ≤ 500, name ≤ 60, override keys from the catalog);
  - secrets sealed; a blank secret on `PATCH` keeps the saved one; `secret_set` in answers; Email refused while the server's email isn't set.
  - Verify: integration tests show the token never comes back, another person's channel gives `404`, a bad kind or field gives `400`, and deleting a session drops its This device channel.
- [x] 1.5 Regenerate OpenAPI and `packages/api-client` (`pnpm generate:api`).
  - Verify: `pnpm typecheck` passes.

## 2. Server: sending

- [x] 2.1 `src/notify/channels.rs` has senders for Telegram, Discord, Slack, ntfy, Webhook and This device.
  - Each has a 10 s timeout, one retry after 30 s, and writes `last_error` or `last_ok_at`.
  - Base URLs come from `AppState` config.
  - Verify: integration tests against a local axum receiver on a random port check each sender's request shape (method, path, headers, JSON), plus an error kept on the channel after a 401.
- [x] 2.2 `send(state, Notice)`:
  - it picks people, filters by item visibility, applies `wants`, and spawns the deliveries;
  - `POST /me/channels/{id}/test` sends right away and answers `{ok, error}`.
  - Verify: integration tests:
    - Test reaches the receiver;
    - a notice for Sam's item doesn't reach Lee, who can't see the library;
    - an override "off" blocks it;
    - the main switch off blocks everything.
- [x] 2.3 Email:
  - the `lettre` dependency;
  - the SMTP settings in `settings` with a sealed password;
  - `GET` and `PUT /server/email`, `POST /server/email/test` (admins);
  - the Email sender.
  - Verify: a unit test of the message built (sender, address, subject, plain body; no link yet, see the `shortcut:` in `channels.rs`); `400`/`403` tests for the endpoints; `cargo clippy` clean.

## 3. Server: what triggers notifications

- [x] 3.1 Requests, in `api/requests.rs` where `request.changed` is published:
  - Request decided and Request available go to the requester;
  - New request goes to admins.
  - Verify: an integration test: Sam's request accepted then made available reaches only Sam's webhook, and creating it reaches the admin's.
- [x] 3.2 A bus listener (the pattern in `acquire/monitor.rs:894`):
  - download imported → Download done;
  - failed or stalled → Download failed;
  - `library.scan` finished with `added > 0` → New in libraries, one per library, filtered per person;
  - `library.scan` failed → Server problem.
  - Verify: integration tests publishing those events check who receives what.
- [x] 3.3 New episode at scan end:
  - episodes added since the scan started, for people who played the show in the last 90 days or monitor it;
  - grouped per show and person, with a single summary past 200;
  - a `shortcut:` note on the 90-day choice.
  - Verify: an integration test with a shows library: Alex watched episode 1, a rescan adds episode 3, and only Alex gets "New episode".
- [x] 3.4 Shared with you (a playlist shared; invitations reach people with no account here, so they are left out), and server problems from a failed connections sync or a share going offline.
  - Verify: integration tests for a playlist share reaching the invitee and a failed sync reaching admins.
- [x] 3.5 Daily checks in the jobs scheduler:
  - free space under 5% on a library root → Server problem, once a day;
  - the `latest.json` version newer than this server's → Update available, once per version (stored in `settings`).
  - Verify: unit tests of the "newer version" and "once a day" decisions; the feed URL is injectable and an integration test uses a local receiver.

## 4. Web: settings pages

- [x] 4.1 `pages/settings/notifications.tsx`, listed in `SettingsLayout.tsx`, per server:
  - the main switch;
  - the notifications in two groups (admins only for the second), with descriptions;
  - `data-arrival` on the main switch.
  - Verify: vitest for the page's data mapping (catalog to rows, admin filtering); typecheck.
- [x] 4.2 Channels on that page:
  - a card per channel: icon, name, switch, Test (shows ok or the error), last error, Delete;
  - "Notifications" with Same, On and Off per notification;
  - an **Add a channel** dialog listing the kinds, each with fields and a "how to get this" line;
  - expert fields (the ntfy server, webhook) behind Advanced.
  - Verify: vitest for the three-state override mapping and the PATCH bodies (blank secret left out).
- [ ] 4.3 This device:
  - adding it asks the system permission (`requestNotificationPermission`) and creates the channel for this session;
  - `SystemNotifications.tsx` shows `notification` events and drops its download, library and request logic;
  - playback and cast stay;
  - the old group switches in `pages/settings/index.tsx` are removed;
  - a one-time step creates the channel when the device had those groups on.
  - Verify: vitest of the one-time step, and a hand check in the desktop app (a Test shows a system notification).
- [x] 4.4 `pages/server/[key]/settings/email.tsx`, listed in `ServerLayout.tsx`:
  - the SMTP form (security under Advanced, port 587 and STARTTLS by default) and Test.
  - Verify: typecheck, and the e2e in 4.5.
- [x] 4.5 E2E `apps/web/tests/e2e/notification-channels.mjs` (Chrome; `notifications.mjs` keeps the device's own Playback and Casting), with a local receiver:
  - add a Webhook channel, press Test, and the receiver gets it;
  - set "New in libraries" to Off on it;
  - turn the main switch off;
  - D-pad: the page opens on the main switch and every control is reachable.
  - Verify: `node apps/web/tests/e2e/notification-channels.mjs` passes.
- [x] 4.6 `/impeccable audit` and `/impeccable polish` on both pages.
  - Verify: the audit's findings are fixed or noted.
  - Done: rendered scan clean; the beta badge was raised to 11px.

## 5. Docs

- [x] 5.1 `apps/site/src/content/docs/notifications.md`:
  - each notification;
  - how to set up each channel (Telegram bot and chat id, Discord and Slack webhooks, ntfy topic, a webhook's JSON);
  - overrides;
  - This device;
  - email for admins.
  - Update `system-notifications` mentions in other docs.
  - Verify: `pnpm --filter site build` passes.

## 6. Integration

- [ ] 6.1 The full pre-commit checks (`cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`, `pnpm typecheck && pnpm test`).
  - Then a hand test on Claudy, after a database backup: you add your own Telegram bot, press Test, and request a title as another user to see Request available arrive.
  - Verify: the checks pass, and the messages arrive.
