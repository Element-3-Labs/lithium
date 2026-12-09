## Why

People can only turn each kind of notification on or off. They can't say "only my Movies library", "no horror", or "not new seasons", although server channels can already pick their libraries. The audit also found real problems:
- "N new in Movies" checks library access only, so an age-limited person sees titles and posters above their limit, and hidden titles.
- A new library announces its whole contents.
- A new album by an artist already in the library is never announced.
- A busy scan can lose its notifications.
- Any user can make the server post to addresses on its own network.

## What Changes

- **New titles wait for their details.** New-media notices are sent once the new titles' metadata (genres, age rating) is in, or after 30 minutes. Several scans of one library in that time become one notice.
- **Each person's list is their own.** "N new in Movies" and the large new-episodes summary list only titles the person may see (age limit, language, hidden titles), and then only what their filters keep. Server channels get only shown titles.
- **Filters, for people, their channels and server channels:**
  - **Libraries:** every library, or chosen ones. Per person, and a channel can choose its own. Server channels keep their library choice.
  - **Genres to skip.**
  - **What counts as new:** movies, new shows, new seasons of shows already there, specials, albums, and videos. Everything except specials is on by default.
  A person's channel uses the person's choice ("As above") unless it makes its own.
- **New music is told by album**, e.g. "Discovery (Daft Punk)", with the album's cover.
- **A library's first scan** sends one line, "Movies is ready: 2,000 titles", instead of listing everything. Titles announced in the last 30 days (same library, kind, title and year) aren't announced again, for example after files move.
- **Notices aren't lost:** each event is handled on its own task, so a slow one doesn't make the listener fall behind. A lag is logged.
- **Network safety:** a non-admin's webhook, Discord, Slack or ntfy address must not point at the server's own network (loopback, private, link-local or unique-local addresses). This is checked when saving and again when sending.
- **Small fixes:**
  - A declined request shows 🚫.
  - Testing "This device" fails with "No app open on this device" when no app is connected.
  - The open notification changes are folded into the main spec.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `notifications`: filters, waiting for details, per-person lists, first scans, albums, address checks.

## Impact

- **Server:**
  - `notify/{mod.rs,sources.rs,channels.rs}`, `api/notifications.rs`, `library/scan.rs`;
  - a migration: `users.notify_libraries`, `notification_channels.filters`, `server_channels.filters`, `new_titles_pending`, `announced_titles`.
- **Client:** `packages/api-client` (regenerated), `packages/core/src/notifications.ts`, `apps/web/src/pages/settings/notifications.tsx`, `apps/web/src/pages/server/[key]/settings/notifications.tsx`, `components/settings/` (shared library and genre pickers).
- **Tests:** `crates/lithium-server/tests/it/notifications.rs`; e2e `notifications.mjs`, `notification-channels.mjs`, `server-channels.mjs`.
