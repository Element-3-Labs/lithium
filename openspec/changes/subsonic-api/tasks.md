## 1. Server

- [ ] 1.1 Migration: `subsonic_passwords`, `subsonic_queues`; `md-5` dependency
- [ ] 1.2 `src/subsonic/`: mount `/rest/{method}`, parameters, envelopes, XML converter (unit test), error codes
- [ ] 1.3 Sign-in with the app password (token and plain forms, throttled)
- [ ] 1.4 Browse, lists, search
- [ ] 1.5 Stream (original and converted), download, cover art, lyrics
- [ ] 1.6 Stars, ratings, scrobble, playlists, play queue, user
- [ ] 1.7 `GET`/`POST`/`DELETE /api/v1/me/subsonic`
- [ ] 1.8 Tests: `tests/it/subsonic.rs`

## 2. Web and docs

- [ ] 2.1 Settings → Music apps page, nav entry, command palette entry
- [ ] 2.2 Site docs `music-apps.md`; PRD line

## 3. Checks

- [ ] 3.1 `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`; `pnpm typecheck && pnpm test`
- [ ] 3.2 e2e `apps/web/tests/e2e/music-apps.mjs` (make a password, call the API with a token, turn off, code 40) and `agents.mjs` pass
- [ ] 3.3 Manual curl walk of the main methods (XML and JSON)
