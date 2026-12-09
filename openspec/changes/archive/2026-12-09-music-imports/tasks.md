## 1. Server

- [x] 1.1 Migration: `app_connections` kinds `jellyfin` and `navidrome`, `app_connection_users.secret`
- [x] 1.2 Shared track matcher `connections/matching.rs`; Plex and scrobbling use it
- [x] 1.3 `connections/music.rs`: favorites, ratings, plays (newer wins), playlists copied once, marks; nothing through the scrobble hooks
- [x] 1.4 Jellyfin: test, users mapped by name, import
- [x] 1.5 Navidrome: test, a checked account per person, import over Subsonic
- [x] 1.6 API: new kinds, people with `secret_set`, Navidrome accounts, import through `/sync`; regenerate the API client
- [x] 1.7 Integration tests in `tests/it/connections.rs` with stub Jellyfin and Navidrome

## 2. Web

- [x] 2.1 Connections page: Jellyfin and Navidrome cards (add, people, Import, result)

## 3. Checks

- [x] 3.1 e2e `apps/web/tests/e2e/music-imports.mjs`
- [x] 3.2 Pre-commit checks
