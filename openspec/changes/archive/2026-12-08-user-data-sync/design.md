# Design

## Context
See proposal.md for the why. Each server has its own `users` row per person, with settings in `users` columns and `user_avatars`, history in `user_item_state`, Favorites/Later and playlists in `playlists` + `playlist_items`. Item ids are local to a server; the apps already name titles across servers by provider id (`lib/titles.ts`: `providerRef`, `childRef`). The client holds a token per server and one event socket per server; servers never call each other for a person's data.

## Goals / Non-Goals

**Goals:**
- One generic store per server (`user_sync`) that every write path stamps and the client merges.
- Correct catch-up for a server that was away for any time, without the client keeping a copy of every entry.

**Non-Goals:**
- Real-time collaboration on one playlist from two servers (newest whole-playlist edit wins).
- Clock synchronisation between servers.

## Decisions

### Entries live next to the native tables, which stay the source the app reads
`user_sync (user_id, key, value, changed_at, deleted, pending, seq)` holds the stamped copy; handlers keep reading and writing their own tables. Stamping reads the native row back (one SQL expression per setting, one query for history rows) so the entry is exactly what the server stores. Alternative: make `user_sync` the only store — rejected, every read path would change.

### Refs are computed by the server, in SQL
`sync::REF` is one SQL expression over an item `i`, its parent `p` and grandparent `g`, matching the apps' `providerRef`/`childRef`: top-level titles by their best provider id per kind, seasons `~S`, episodes `~SeE`, tracks `<album ref>~t<n>`. The same expression is inlined in migration 0073's backfill; a unit test in `db.rs` upgrades a populated 0072 database and checks the backfilled keys. Resolving a ref uses the 0050 provider indexes (and a new MusicBrainz one) and walks down by number.
- shortcut: tracks have no disc number in the database, so a two-disc album's track 3 of each disc share `~t3`; the first wins. A disc column would make it `~d1t3`.
- shortcut: a bare `tmdb-603` may be a movie or a show without TVDB/TVmaze id (TMDB numbers each separately); both match. Kind-qualified refs would avoid it.

### Stamps never go back on one server
`touch` stamps `max(now, stored + 1)` ms, so a change made here always beats what this server held, even if another server's clock ran ahead. `seq` is per account (`max(seq) + 1` in the same statement); the plan's server-wide counter adds nothing since every reader reads one account.

### Merging: newer wins, tie keeps
`PUT /me/sync` keeps an entry only if `changed_at > stored`. A kept entry is applied to the native tables with the same validation as the endpoint (`apply_profile`, `equalizer::validate`, `sidebar::validate`, the notification catalog, avatar decoding, playlist name rules). Entries failing validation, with unknown keys, or stamped more than a day ahead are skipped (not stored), so a newer client can't wedge an older server. An email another account uses here keeps the entry but leaves the column as it was.

### Pending entries
Applying a `state:`/`favorite:`/`later:` entry resolves its ref to every local copy (several libraries may hold one title). Nothing found → the entry is stored with `pending = 1`. `sync::apply_pending(db)` re-applies pending entries after each scan that added items and after each metadata run that matched items. A playlist entry is pending while any of its refs is unresolved; stamping a playlist carries over refs of the previous entry that don't resolve here, so editing it on a server that lacks some titles doesn't drop them elsewhere. Items with no ref stay in a playlist when an entry is applied.

### Favorites and Later are diffed, playlists stamped whole
`playlists.rs::touch` (called after every playlist change) calls `sync::stamp_playlist`: for Favorites/Later it compares the list's refs with the live entries and stamps added ones and tombstones for removed ones (a pending entry, whose title isn't here, is never tombstoned); for a manual playlist it stamps `playlist:<sync_id>` with name, description and refs. Deleting stamps a tombstone. shortcut: smart playlists aren't synced (their rules name local library ids).

### The client is the bridge, with a cursor per pair of servers
For each (source S, target T) pair of the person's accounts, the client keeps the highest seq of S already given to T (`lithium-sync`). A round reads each reachable S after the lowest of its cursors, and sends T the newest entry per key among the other servers' entries above T's cursors; cursors move only when T accepted. A server away for a year keeps old cursors, so it gets everything it missed. Alternative: a client index of every server's stamps — rejected, it grows with history (thousands of entries per server).

Device preferences (Home layout, crossfade, subtitle size, ratings) take part as one more source: their stamps are kept per household person (or `''`), and a newer server value is written to their localStorage key and store. Writing one stamps it with the device clock.

### Triggers
A round runs after `loadSession`, when a server is signed in to or becomes reachable, and 5 s after a `me.synced` event (debounced). Servers send `me.synced` whenever they stamp or keep an entry, which covers "after the person changes something" on any app. No polling.

### Replaced paths
`mirrorProgress` is removed (progress reaches other servers through sync, and other copies on one server through the stamp). The sidebar and equalizer stay read from the person's first server and refresh after a round. The household keeps pushing age limit and PIN; a person's language is sent only with the change that set it, not on retries.

## Risks / Trade-offs
- [Server clocks] newest-wins compares two servers' clocks → `touch` never stamps below the stored entry, far-future stamps are refused; a server whose clock is hours behind can still lose a near-simultaneous change.
- [Volume] the first round reads all entries (history can be thousands) → paged reads (1000 per page) and batched writes; after that only changes travel.
- [Echo] an entry kept by T gets a new seq on T and is offered back to S once → S's tie keeps its own and stores nothing, so it stops there.
- [Avatar size] the photo travels base64 in its entry (a 512 px JPEG, ~100 KB) → acceptable; it changes rarely.

## Migration Plan
Migration 0073 creates `user_sync`, `playlists.sync_id` (filled for every playlist) and indexes, then backfills: settings that differ from their defaults with `changed_at` 0; history from `user_item_state` stamped with `last_played_at`; Favorites/Later from `playlist_items.added_at`; manual playlists from `updated_at`. It runs inside the usual pre-upgrade backup. Rolling back means restoring that backup; an older server ignores the extra table and column.
