# Design

## Library and storage
`whatsapp-rust` 0.8 (MIT; the WhatsApp Web multi-device protocol), without voice/calls. Its session (keys, device, app state) lives in its own SQLite file, `whatsapp.db` in the data folder, through the library's `SqliteStore` (diesel).

Rust links one SQLite per program: `SqliteStore` uses `libsqlite3-sys` 0.40, sqlx 0.8 uses 0.30. Two ways out were measured (spike):
- **Our own storage backend** on Lithium's database: the `Backend` trait has ~168 methods; the library's in-memory reference is 4,600 lines. Too much code to own and keep in step with the protocol.
- **sqlx 0.9**, which uses `libsqlite3-sys` 0.40 like `SqliteStore` (chosen). The upgrade is mechanical: sqlx 0.9 asks that SQL built at runtime be marked `sqlx::AssertSqlSafe(..)` (≈245 places, all `format!` around constants like `{NOW}`, never user input), plus a few `&str` parameters that become `AssertSqlSafe(sql)`. No behaviour change.
  Reviewed after the upgrade (≈250 places): what is formatted in is constants (`{NOW}`, column lists), table and column names from fixed lists, SQL fragments picked by an enum or a `match` on known names, and values the server itself holds (a user id and role from the session, language codes kept only when three lowercase letters). No text from a request is formatted into SQL; it is bound.

## The session
`notify/whatsapp.rs` owns one client, started at boot when `whatsapp.db` holds a linked device, and kept connected (the library reconnects). State for the UI: `unlinked`, `linking { qr | code }`, `connected { number }`, `disconnected { error }`.
- Link: `POST /server/whatsapp/link` with nothing (QR: the codes rotate; the card shows the current one, refreshed through the events stream) or `{ phone }` (pairing code typed in WhatsApp → Linked devices → Link with phone number).
- Unlink: logs out and deletes `whatsapp.db`.
- Groups: `list_participating()` → `{ id, name }`.

## Sending
`trait Sender { send(to: Jid, text) }`: the live client, or a fake in tests that records what it would send. `channels::deliver` for kind `whatsapp`: a person's channel keeps a phone number (`config.phone`, E.164 digits → `<digits>@s.whatsapp.net`); a server channel keeps a group id (`config.group`, `…@g.us`) and its name for display. Text only: title, body, then the link path.

## Kinds
Migration widens the `kind` CHECKs of `notification_channels` and `server_channels` with `whatsapp` (SQLite: recreate the tables). The kind needs no secret. The UI greys it out unless `GET /server/whatsapp` (public part: `{ linked: bool }` for any signed-in person) says linked.

## Tests
Server tests use the fake sender: a personal channel sends to `<digits>@s.whatsapp.net`, a server channel to its group, nothing linked fails with a kept error, admin-only endpoints answer 403 to others. The e2e uses a server started with `LITHIUM_FAKE_WHATSAPP=1` (debug builds only), which links instantly with a fake QR and lists two groups.

## As built (differences from the plan above)
- **Who sees what**: `GET /server/whatsapp` is for admins only (state, QR or pairing code, number, error), like the rest of the server's notification settings. People learn whether a WhatsApp channel can be added from `whatsapp_ready` in `GET /me/notifications`, next to `email_ready`: no second endpoint with a public part.
- **QR refresh**: the server publishes `whatsapp.changed` (no data: the QR is for admins only) and the card asks for the status again.
- **The stand-in**: no separate `Sender` trait; the stand-in is a mode of `notify::whatsapp::WhatsApp`, since linking and the groups need faking too, not only sending. Tests use `WhatsApp::fake()`. `LITHIUM_FAKE_WHATSAPP=1` is honoured in every build, not only debug ones: the e2e runner starts the release binary (`target/release/lithium-server`), and sets the variable for every server it starts, like its stand-ins for LRCLIB and Radio Browser (`LITHIUM_LRCLIB_URL`…). The server logs a warning when it is on. It only ever sends nothing, so it opens no hole.
- **Text**: title and body, without the link path (the same shortcut as the other chat channels: the server knows no public address to make it a link).
- **A group channel's name**: the channel's own name (the card's), set to the group's name when picked; only the group id is in `config.group`.
- **Backups** hold the database, not `whatsapp.db`: after a restore, an admin links the number again (the channels are kept).
