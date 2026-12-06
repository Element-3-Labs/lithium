# Design

## Context

- **No outgoing notifications today.** The server sends none. Device pop-ups come from `apps/web/src/components/SystemNotifications.tsx`, which listens to the event stream and fetches the API to word each alert. Their switches live in `localStorage` (`apps/web/src/lib/notifications.ts`).
- **The event bus** (`src/events.rs`, `EventBus::publish` and `publish_to`) carries untyped `{type, data}` messages. Server code already subscribes to it: `src/acquire/monitor.rs:894-912` reacts to `download.completed`.
- **Some events carry too little to say who to tell.** `request.changed` carries only `{id}`, and no event says "new episode".
- **Per-person settings** are JSON columns on `users` (`sidebar`, `equalizer`), read and written by `GET`/`PUT /me/…` (`src/api/sidebar.rs`).
- **Secrets** are sealed with `Secrets::seal` and opened with `Secrets::open` (`src/share/secrets.rs`, key in `<data>/secrets.key`). `src/api/connections.rs` stores them this way and answers `secret_set`.
- **`reqwest`** (rustls) is already a dependency.

## Goals / Non-Goals

**Goals:**
- One rule, in one place, decides who gets what where.
- Senders are small and independent: adding a channel kind means adding one function.
- Deliveries never slow the request or job that triggered them.

**Non-Goals:**
- A queue that survives restarts: a notification pending at shutdown is lost.
- Templated or localized messages: they are English, like the app.

## Decisions

1. **A `notify` module with three parts.**
   - The **catalog**: a static list of keys, each with whether it's admin only and its default.
   - **`wants(prefs, channel, key, is_admin)`**: the spec's rule, as a pure function, so it can be unit-tested.
   - **`send(state, Notice { key, users, title, body, link })`**:
     - it picks the target people and filters titles by `item_visible` when there is an item;
     - it loads their preferences and channels in one query each;
     - it spawns one task per delivery.

   Callers build the words. The module only routes.
   *Alternative:* typed events on the bus that the notifier interprets. Rejected: most events lack the people and the words, so the notifier would end up querying everything back anyway.

2. **Sources: the bus for what it carries, direct calls for the rest.** A listener task, like the one in `monitor.rs`, maps events:
   - `download.imported`, `download.failed`, `download.stalled` → the admin download notifications;
   - `library.scan` finished → "New in libraries" (`added > 0`) and "New episode";
   - `library.scan` failed → a server problem.

   Other notifications are called directly where they happen:
   - requests: in `api/requests.rs` (who asked, the new state, new requests for admins);
   - shares: playlist shares and invitations;
   - connections: a sync that fails;
   - shares (SMB): one that goes offline.

   - **New episode:** at "finished", the episodes added since the scan started are found from `items.added_at` and joined to `plays` (the last 90 days) and to monitoring, per person. It is grouped per show and person: "3 new episodes of X".
   - **Daily checks** run in one task, through the existing jobs scheduler:
     - free disk space on each library root: under 5% sends a server problem, once a day;
     - `latest.json` from the GitHub release feed (the desktop updater's): sent once per version, the version last told stored in `settings`.

3. **Storage.**
   - `users.notifications` is a JSON column: `{"on": true, "kinds": {"episode.new": true}}`. Missing keys mean the catalog default, so new notifications need no migration.
   - The `notification_channels` table has these columns:
     - `id`, `user_id` (FK, cascade), `kind`, `name`;
     - `config` (JSON, nothing secret), `secret` (BLOB, sealed);
     - `session_id` (nullable; only for This device, FK to sessions with cascade, so a signed-out device drops its channel);
     - `enabled`, `overrides` (JSON `{key: bool}`), `last_error`, `last_ok_at`.
   - The SMTP settings are rows in the `settings` table, with the password sealed.

4. **Senders** (`notify/channels.rs`). Each sender takes the channel's config, its opened secret and the notice, and returns `Result<(), String>`. The errors are short and readable, for example "Telegram: Unauthorized".
   - **Telegram:** `POST https://api.telegram.org/bot<token>/sendMessage`, with `{chat_id, text, link_preview_options}`. The text is plain, with the link at the end.
   - **Discord:** `POST <webhook>` with `{content}`.
   - **Slack:** `POST <webhook>` with `{text}`.
   - **ntfy:** `POST <server>/<topic>`, with headers `Title`, `Click` and an optional `Authorization: Bearer`.
   - **Webhook:** `POST <url>` with `{key, title, body, link, server}`.
   - **Email:** `lettre` (tokio, rustls; SMTP transport only). It is plain text, and the link is absolute, built from the server's public address when known.
   - **This device:** `events.publish_to([session_id], "notification", {key, title, body, link})`. If the session has no live connection, nothing is sent, and that is not an error.

   Each request has a 10 s timeout and is retried once after 30 s. The outcome is written to `last_error` or `last_ok_at`.
   - Base URLs (Telegram API, ntfy default) come from `AppState` config, so tests can point them at a local receiver.
   - Webhook and ntfy URLs may point at a LAN address (Home Assistant, a self-hosted ntfy). Only the person can add one, for themselves.

5. **This device replaces the device groups.**
   - `SystemNotifications.tsx` keeps the playback and cast pop-ups, which are local events.
   - It drops its own downloads, library and request logic, and shows the `notification` events instead, through the existing `notify()` (Tauri or the browser).
   - The old setting keys are read once: a device that had any of those groups on gets a This device channel created at next start (a migration in the web app). The device keys are then deleted.

6. **API** (OpenAPI regenerated):
   - `GET /me/notifications` answers `{on, kinds: [{key, admin, enabled, default}]}`; `PUT` accepts `{on, kinds: {key: bool}}`, with unknown keys refused.
   - `GET` and `POST /me/channels`, `PATCH` and `DELETE /me/channels/{id}`, `POST /me/channels/{id}/test`. The test answers `{ok, error}`.
   - Bodies are validated:
     - the kind and its required fields;
     - URLs: http or https only, at most 500 characters;
     - names: at most 60 characters;
     - override keys: only from the catalog.
   - `GET` and `PUT /server/email`, `POST /server/email/test`: admins only.

## Risks / Trade-offs

- **[Spam if a scan re-adds a whole library]** → One summary per library per scan, and "New episode" grouped per show. A scan that adds more than 200 episodes sends a single summary.
- **[A bad webhook slows sending]** → Each delivery is its own task, with a 10 s timeout, so one channel never delays the others.
- **[Secrets unreadable after a lost `secrets.key`]** → The channel shows "Saved secret can't be read: enter it again". It is never sent with an empty secret.
- **[Leaking titles]** → Every notice that names an item is filtered per person with the library visibility and age rules before sending.
- **[Notifications lost on restart]** → Accepted. They are not persisted (see Non-Goals).

## Migration Plan

1. Migration `0067_notifications.sql` adds the column and the table. The rollback is the previous binary, which ignores them.
2. On the first start of the new web app, a device that had downloads, library or request pop-ups on gets a This device channel, and the old keys go.
3. Archive the `system-notifications` change before this one, so its per-device spec exists to be replaced at archive time.
