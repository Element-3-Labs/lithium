## 1. Server

- [x] 1.1 Migration: `user_scrobblers`, `scrobble_queue`, `scrobble_imports`
- [x] 1.2 `scrobble` module: ListenBrainz and Last.fm clients (signed calls), provider URLs, Last.fm keys (build, then metadata settings)
- [x] 1.3 Hooks: finished plays queue (one per play), now playing on a new play, Favorites love/unlove; a ticker sends the queue with retries
- [x] 1.4 API `/me/scrobblers`: list, link ListenBrainz, Last.fm connect and finish, switch, remove, import; regenerate the API client
- [x] 1.5 Past plays import as a job, idempotent, matched by MusicBrainz id or artist/title
- [x] 1.6 Integration tests `tests/it/scrobble.rs` with stub services

## 2. Web

- [x] 2.1 Settings → Music apps: Listening history card (ListenBrainz, Last.fm, Import)
- [x] 2.2 Metadata settings: Last.fm key and secret under Advanced

## 3. Checks

- [x] 3.1 e2e `scrobbling.mjs`
- [x] 3.2 Pre-commit checks
