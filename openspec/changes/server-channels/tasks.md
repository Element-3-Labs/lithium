# Tasks

## 1. Server

- [x] 1.1 Migration `0074_server_channels.sql`: table `server_channels` (kind without device, sealed secret, enabled, `kinds`, `libraries` NULL = all, last_error, last_ok_at).
- [x] 1.2 `notify/mod.rs`: `Kind.server`, `Audience::Server`, routing to server channels (key and library filters; never `Users` notices), `Table` for outcomes.
- [x] 1.3 `notify/sources.rs`: public twins of `episode.new` (per show, or one summary) and `request.available` ("Now available", once per title).
- [x] 1.4 `api/notifications.rs` + routes: `GET`/`POST /server/channels`, `PATCH`/`DELETE /server/channels/{id}`, `POST /server/channels/{id}/test`, admins only, secrets sealed and never returned.
  - Verify: `tests/it/notifications.rs` `server_channels_are_for_admins_and_keep_their_secret` and `server_channels_carry_what_they_chose_once`.

## 2. Web

- [x] 2.1 `pnpm generate:api`.
- [x] 2.2 Server → Settings → **Notifications** (from `email.tsx`, which redirects): Email cards and a **Channels** card; the add dialog and fields shared with Settings → Notifications (`components/settings/ChannelDialog.tsx`); per channel, notification switches and a libraries choice. Nav renamed.

## 3. Docs

- [x] 3.1 PRD FR-17 Notifications; site `notifications.md`: server channels and a public Telegram channel how-to.

## 4. e2e

- [x] 4.1 `apps/web/tests/e2e/server-channels.mjs` (registered in `run.mjs`): an admin adds a webhook server channel, tests it, a scan posts "1 new in …", turned off nothing more arrives; a non-admin doesn't see it. `server-settings.mjs` and `notification-channels.mjs` still pass.
