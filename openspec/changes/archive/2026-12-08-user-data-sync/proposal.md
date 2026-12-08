# Proposal

## Why
A person signed in to several Lithium servers has a separate account on each, and their data lives only where it was made: only watch progress is copied today (from the player, to the other copies it knows), and the "everywhere" settings (equalizer, sidebar) are really kept on one server. A server that is off for a while, or a new one, starts from nothing. People want every server they use to hold a full copy of their own data, so none is a single point of loss and a stale server catches up by itself (FR-15: per-user state; FR-13: client API).

## What Changes
- Each server keeps a person's data as **stamped entries**: `key → value + changed_at + deleted`, with a per-account change counter so a reader can ask for what changed since last time.
- Entries cover **settings** (languages, subtitles, Advanced, activity sharing, Later behaviour, email, equalizer, sidebar, notification switches, photo, and the Home layout, crossfade, subtitle size and rating preferences that so far lived on one device), **watch history** (position, watched, plays), **Favorites and Later**, and **manual playlists**.
- Titles are named by provider ids (`tmdb-603`, `thetvdb-81189~2e5`, `mb-…~t3`), so the same title matches on every server; an entry for a title a server lacks waits there and applies once a scan or a match brings the title.
- Every existing write path stamps its entry; `GET /api/v1/me/sync?after=` and `PUT /api/v1/me/sync` read and merge them; the newest change wins per entry, a tie keeps the stored one. A stored change sends `me.synced` to the person's apps.
- The client app is the bridge: it reads each signed-in, reachable server's changes and gives every server what it lacks — at start, on signing in, when a server comes back, on `me.synced`, and a few seconds after a change. No server talks to another for this.
- The player stops copying progress to other copies itself (sync does it); the household no longer re-sends a person's language on retries.
- Settings → Servers shows, per server, whether the person's data is up to date there.

## Capabilities

### New Capabilities
- `user-data-sync`: a person's own data kept on every server they use: the entries, newest-wins merging, pending entries for missing titles, the sync API and event, and the app's sync rounds.

### Modified Capabilities
None at requirement level: existing endpoints keep their behaviour and additionally stamp entries (covered by the new capability).

## Non-goals
- Servers syncing with each other directly, or a central account service.
- Sessions, devices, API tokens, notification channels (their secrets are sealed per server), per-library languages, the setup checklist, roles, permissions, age limits, PINs and requests.
- Smart playlists (their rules name one server's libraries and ids).
- Titles without a provider id (no way to name them across servers).

## Impact
- Server: migration 0073 (`user_sync`, `playlists.sync_id`, backfill), new `src/sync.rs` and `src/api/sync.rs`, stamping in `api/me.rs`, `api/users.rs`, `api/household.rs`, `api/equalizer.rs`, `api/sidebar.rs`, `api/notifications.rs`, `api/avatars.rs`, `api/playback.rs`, `api/playlists.rs`, `connections/plex.rs`; pending entries applied after scans and metadata runs.
- API client regenerated; MCP and API docs pick the endpoints up from the OpenAPI.
- Web app: `lib/userSync.ts` (new), session/events wiring, `lib/offline/progress.ts` (`mirrorProgress` removed), sidebar, equalizer, Home layout, crossfade, rating and subtitle-size preferences, Settings → Servers.
- Docs: a "Your data on every server" page.
