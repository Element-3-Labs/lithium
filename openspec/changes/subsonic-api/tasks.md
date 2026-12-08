## 1. Server

- [x] 1.1 Migration (`0076_subsonic.sql`): `subsonic_passwords`, `subsonic_queues`; `md-5` dependency
- [x] 1.2 `src/subsonic/`: mount `/rest/{method}`, parameters, envelopes, XML converter (unit test), error codes
- [x] 1.3 Sign-in with the app password (token and plain forms, throttled)
- [x] 1.4 Browse, lists, search
- [x] 1.5 Stream (original and converted), download, cover art, lyrics
- [x] 1.6 Stars, ratings, scrobble, playlists, play queue, user
- [x] 1.7 `GET`/`POST`/`DELETE /api/v1/me/subsonic`
- [x] 1.8 Tests: `tests/it/subsonic.rs`

## 2. Web and docs

- [x] 2.1 Settings → Music apps page, nav entry, command palette entry
- [x] 2.2 Site docs `music-apps.md`; PRD line

## 3. Checks

- [x] 3.1 `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`; `pnpm typecheck && pnpm test`
- [x] 3.2 e2e `apps/web/tests/e2e/music-apps.mjs` (make a password, call the API with a token, turn off, code 40) and `agents.mjs` pass
- [x] 3.3 Manual curl walk of the main methods (XML and JSON)

## Notes

- The play queue has its own table (`subsonic_queues`) rather than a `user_sync` entry: its item ids are this server's, and sync entries travel to the person's other servers.
- Playlist cover art uses the first song's album id (no `pl-` ids).
- `coverArtRole` is false: apps can't change pictures.
- The FFmpeg Lithium downloads has no LAME or libopus: conversions fall back to AAC (ADTS).
