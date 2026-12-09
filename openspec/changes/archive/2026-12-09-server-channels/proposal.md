# Proposal

## Why

Every notification channel belongs to a person (Settings → Notifications). A server also wants to publish on its own: "3 new in Movies" in a public Telegram channel its community follows, or downloads and problems in an admins' Discord, without anyone's personal channel standing in for it. People's own channels stay exactly as they are. Implements PRD FR-17 (notifications).

## What Changes

- **Server channels**, managed by admins in **Server → Settings → Notifications** (the former **Email** page, renamed; the old address leads there): the server's email card as before, plus a **Channels** card to add, edit, test, turn off and remove a server channel.
  - Kinds: Telegram (a public `@channel` the bot administers works), Discord, Slack, Email, ntfy, Webhook. Not "This device".
  - Per channel: which notifications it carries (switches) and which libraries it is told about (every library by default).
  - Notifications a server channel can carry: new in libraries, new episodes, request available (worded without who asked), new request, download done or failed, server problem, update available. Never the personal ones (request accepted or declined, shared with you).
  - A new channel carries new in libraries, new episodes and request available; the admins' ones stay off until switched on.
  - Each channel shows its last error and last delivery, has a **Test** button; its secret is sealed and never returned.
- **Public twins** of personal notices: a new episode is posted once per show to server channels (whoever follows it), and a request that arrived as "Now available · Title", once per title.

## Capabilities

### New Capabilities

### Modified Capabilities
- `notifications`: the server's own channels, next to each person's.

## Non-goals

- A public web address in messages (links stay paths; see the `shortcut:` in `notify/channels.rs`).
- Per-channel wording or templates; rate limits per channel.
- Personal notifications (request decided, shared with you) on server channels.

## Impact

- Migration `0075_server_channels.sql` (table `server_channels`).
- `notify/{mod.rs,sources.rs}`: `Audience::Server`, routing to server channels, `Kind.server`, `Table` for outcomes, the public twins.
- `api/notifications.rs`: `GET`/`POST /server/channels`, `PATCH`/`DELETE /server/channels/{id}`, `POST /server/channels/{id}/test` (admins only).
- Web: `pages/server/[key]/settings/notifications.tsx` (from `email.tsx`, which now redirects), `components/settings/ChannelDialog.tsx` (the add dialog and fields, shared with the personal page), `lib/channels.ts`, the server settings nav.
- `packages/api-client` regenerated; PRD FR-17; site doc `notifications.md`.
- e2e: `apps/web/tests/e2e/server-channels.mjs`.
