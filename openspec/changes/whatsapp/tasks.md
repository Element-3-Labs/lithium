# Tasks

## 0. Spike (done in a scratch worktree, nothing in main)

- [x] 0.1 A custom storage backend: measured, ~168 trait methods (reference 4,600 lines): not taken.
- [x] 0.2 sqlx 0.9 + whatsapp-rust `SqliteStore` link together (one `libsqlite3-sys` 0.40); a live connection hands out a pairing QR code.

## 1. sqlx 0.9 (its own commit, `refactor(server): sqlx 0.9`)

- [x] 1.1 Bump `sqlx` to 0.9.1; mark runtime-built SQL `sqlx::AssertSqlSafe(..)` (≈245 places, scripted, then reviewed: only constants are interpolated); `&str` SQL parameters wrapped.
- [x] 1.2 Full checks pass with no other change.

## 2. Server

- [x] 2.1 `whatsapp-rust` (no voice/calls); `notify/whatsapp.rs`: session in `whatsapp.db`, started at boot when linked; link by QR or pairing code, unlink, status, groups; `Sender` trait with a fake (`LITHIUM_FAKE_WHATSAPP=1`, debug builds only).
- [x] 2.2 Migration: `whatsapp` in the `kind` CHECKs of `notification_channels` and `server_channels`.
- [x] 2.3 `channels::deliver` for `whatsapp` (person: phone; server: group), errors kept on the channel.
- [x] 2.4 `GET /server/whatsapp` (linked for anyone signed in; number and state for admins), `POST /server/whatsapp/link`, `DELETE /server/whatsapp`, `GET /server/whatsapp/groups` (admins only).
  - Verify: `tests/it/notifications.rs` WhatsApp tests with the fake sender (phone, group, not linked, 403).

## 3. Web

- [x] 3.1 `pnpm generate:api`.
- [x] 3.2 Server → Settings → Notifications: WhatsApp card (QR shown and refreshed, or pairing code; connected number; Unlink), D-pad usable.
- [x] 3.3 The `whatsapp` kind in `lib/channels.ts` and `ChannelDialog.tsx`: phone number (personal), group picker (server); greyed out with why until linked. Vitest for the phone check.

## 4. Docs

- [x] 4.1 PRD FR-17; site `notifications.md`: linking a spare number, the risk of an unofficial client.

## 5. e2e

- [x] 5.1 `apps/web/tests/e2e/whatsapp.mjs` (registered in `run.mjs`, fake WhatsApp): greyed out before linking; admin links (fake QR) and sees the number; a person adds their number and tests it; an admin adds a group channel; unlink greys it out again. `server-channels.mjs` and `notification-channels.mjs` still pass.
