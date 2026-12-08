## Why

Most songs have no `.lrc` beside them and no lyrics in their tags, so the full player's Lyrics panel rarely shows. LRCLIB (lrclib.net) is a free, open lyrics database with synced lyrics and no key or account, the lyrics counterpart of OpenSubtitles for subtitles.

## What Changes

- `POST /api/v1/items/{id}/lyrics`: when the song has no lyrics of its own, looks them up on LRCLIB by artist, title, album and length (`/api/get`, then `/api/search` keeping a result within 3 s of the song's length), keeps them, and returns them like `GET`. 404 when LRCLIB has none (or only marks it instrumental), 502 when LRCLIB can't be reached. Anyone who can see the song may ask.
- Where they're kept follows the library's artwork storage: **next to the media** writes `<song>.lrc` (synced) or `<song>.txt` (plain) beside the file, recorded in the written-files ledger so it's never written over an owner's file; when the folder can't be written, or with **server's data folder**, they go in the item's folder of the server's data; with **don't store**, nothing is kept.
- `GET /items/{id}/lyrics` also reads lyrics kept in the server's data folder.
- The full player always shows the Lyrics icon button for a library song. Opening the panel shows the song's lyrics, or downloads them first ("Looking for lyrics…"), or says none were found. While the panel stays open, the next songs are looked up the same way.
- Every e2e server talks to a fake LRCLIB (`LITHIUM_LRCLIB_URL`), never the real one.

## Capabilities

### Modified Capabilities
- `library-browsing`: lyrics from LRCLIB, stored per the library's artwork storage.
- `web-ui`: the Lyrics button is always there and downloads missing lyrics.

## Impact

`crates/lithium-server`: `library/lyrics.rs` (LRCLIB lookup, storage), `metadata/mod.rs` (`ProviderUrls::lrclib_api`), `api/items.rs`, `api/mod.rs`, `tests/it/lyrics.rs` and the tests building `ProviderUrls`. `packages/api-client` (generated). `apps/web`: `components/player/LyricsPanel.tsx`, `components/player/NowPlaying.tsx`, `tests/e2e/now-playing.mjs`, `tests/e2e/run.mjs` (fake LRCLIB). Docs: the site's Music page, PRD.
