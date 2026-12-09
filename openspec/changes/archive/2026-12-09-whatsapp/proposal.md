# Proposal

## Why

Many households live in WhatsApp, not Telegram or Discord. People want their notifications there, and a server wants to post to a family or community group. WhatsApp has no free bot API for personal numbers or groups (the Business Cloud API can't post to ordinary groups), so the server links a spare number the way WhatsApp Web does and sends from it. Built into the server: no Docker or extra service to install. Implements PRD FR-17 (notifications).

## What Changes

- **A linked number for the server**, in **Server → Settings → Notifications** (admins): a **WhatsApp** card links a spare number by scanning a QR code with WhatsApp (Linked devices), or by a pairing code typed on the phone. It shows whether it is connected and which number, and can unlink it. The session lives in the server's data folder (`whatsapp.db`).
- **A personal WhatsApp channel kind** in Settings → Notifications: a phone number (international format). Messages come from the server's linked number.
- **A server-channel WhatsApp kind**: picks one of the linked number's groups from a list.
- Until a number is linked, the WhatsApp kind is shown greyed out with "The server's admin links a WhatsApp number first".
- Delivery errors (not linked, disconnected, not on WhatsApp) are kept on the channel like other kinds.

## Capabilities

### New Capabilities

### Modified Capabilities
- `notifications`: WhatsApp channels for people and for the server, from a number the server links.

## Non-goals

- Receiving or answering messages, commands by WhatsApp.
- The official WhatsApp Business Cloud API.
- Several linked numbers per server.
- Media (posters) in messages: text only.

## Risks

- Unofficial protocol (whatsapp-rust): Meta may suspend a number it sees as a bot. The card says to use a spare number.
- The protocol changes: a library update may be needed when WhatsApp changes; until then delivery fails with a kept error, nothing else breaks.

## Impact

- `Cargo.toml`: `whatsapp-rust` (no voice/calls), and `sqlx` 0.8 → 0.9 so both link the same SQLite (see design).
- `notify/whatsapp.rs` (new): the linked session, link/unlink, groups, send; a `Sender` trait with a fake for tests.
- `notify/channels.rs`: `whatsapp` kind for people and server channels; migration widening the kind CHECKs.
- `api/notifications.rs`: `GET /server/whatsapp`, `POST /server/whatsapp/link` (QR or pairing code), `DELETE /server/whatsapp`, `GET /server/whatsapp/groups` (admins only).
- Web: the WhatsApp card, the kind in `lib/channels.ts` and `ChannelDialog.tsx`.
- PRD FR-17; site `notifications.md`.
- e2e: `apps/web/tests/e2e/whatsapp.mjs`.
