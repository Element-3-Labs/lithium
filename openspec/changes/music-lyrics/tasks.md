## 1. Server

- [x] 1.1 `library/lyrics.rs`: LRC parser (stamps, several per line, tags skipped), sidecar then embedded tag; unit tests
- [x] 1.2 `GET /items/{id}/lyrics` (visible items only, 404 without lyrics); `tests/it/lyrics.rs`
- [x] 1.3 Regenerate `api-client`

## 2. Web

- [x] 2.1 `LyricsPanel`: synced lines followed and tappable, plain text; asked for only while the full player shows
- [x] 2.2 Lyrics and details as one panel at a time, kept for the next song
- [x] 2.3 Tests: `currentLine` (vitest), lyrics step in `now-playing.mjs` (Chrome and WebKit)

## 3. Docs

- [x] 3.1 Site Music page, DESIGN.md, PRD phone row
