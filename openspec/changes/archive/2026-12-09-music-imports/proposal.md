## Why

People moving to Lithium from Navidrome or Jellyfin leave their music behind: years of favorites, ratings, play counts and playlists. Lithium should bring them in once, per person, like the Plex sync and the *arr imports.

## What Changes

- Admins can add a Jellyfin connection (address and API key) or a Navidrome connection (address only) in server settings → Connections.
- Jellyfin's users are mapped to Lithium people by name, and an admin can change each mapping. Navidrome speaks the Subsonic API, which reads one person at a time: each person gets their own Navidrome username and password, checked with Navidrome and stored sealed, never sent back.
- Import brings each mapped person's favorites (into their Favorites), ratings, play counts and last played dates (newer wins), and their music playlists (copied once). Tracks match by MusicBrainz id, then by artist, album and title. The result lists the counts and the tracks Lithium doesn't have.
- Running it again adds nothing twice. Nothing imported is sent to Last.fm or ListenBrainz.
- The Plex track matcher moves to a shared module that both imports use.

Decided along the way:
- The import runs in the background through the runner Plex already uses (`POST /integrations/{id}/sync`), and its result shows on the card (`last_result`), because a large library can outlast an HTTP request. It never runs on its own: only when an admin presses Import.
- Navidrome's connection test reads the server's name and version without signing in; each person's account is checked when it is saved.
- An imported rating never replaces one the person already gave in Lithium. A favorite removed in Lithium after an import stays removed.
- Navidrome copies only the playlists the person owns, not the public ones of others.

## Capabilities

### New Capabilities
- `music-imports`: importing each person's music favorites, ratings, plays and playlists from Jellyfin and Navidrome.

### Modified Capabilities

## Impact

- Server: migration `0083_music_imports.sql` (`app_connections` kinds `jellyfin` and `navidrome`, `app_connection_users.secret`), `connections/matching.rs` (shared with Plex and scrobbling), `connections/music.rs`, `connections/jellyfin.rs`, `connections/navidrome.rs`; `/integrations` API: new kinds, people with `secret_set`, a Navidrome account per person (`PUT /integrations/{id}/people` with `password`), the import through `/sync`; regenerated API client.
- Web: `pages/server/[key]/settings/connections.tsx` (Jellyfin and Navidrome cards).
- Tests: `tests/it/connections.rs` (stub Jellyfin and Navidrome), e2e `music-imports.mjs`.
