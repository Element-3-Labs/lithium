## 1. Server

- [x] 1.1 Move what Subsonic and Jellyfin share into `src/music_api/` (visibility, song/album/artist queries and rows, conversion); Subsonic unchanged in behavior
- [x] 1.2 Migration `0084_jellyfin_tokens.sql`; tokens revoked when the music app password is remade or turned off
- [x] 1.3 `src/jellyfin/`: ids, sign-in and token auth, system info, users and views
- [x] 1.4 Items, artists, genres, images, lyrics, instant mixes
- [x] 1.5 Streaming (universal, stream, download), plays, favorites, playlists
- [x] 1.6 Routes at `/jellyfin` and the root paths; empty lists for unanswered list calls; no query in request logs; CORS headers
- [x] 1.7 Integration tests `tests/it/jellyfin.rs`

## 2. Web

- [x] 2.1 Settings → Music apps: "music app password", Subsonic and Jellyfin addresses with the apps they work with

## 3. Checks

- [x] 3.1 e2e `music-apps.mjs` (a Jellyfin client signs in, lists albums, streams, is shut out)
- [x] 3.2 Pre-commit checks
