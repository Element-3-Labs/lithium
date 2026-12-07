## Why

The full-screen music player has room for the words, and many music libraries already carry them: synced `.lrc` files beside the songs, or lyrics in the tags.

## What Changes

- `GET /api/v1/items/{id}/lyrics`: the song's lyrics, read from its file when asked: a `.lrc` or `.txt` with the same name beside it, else its embedded lyrics tag. LRC timestamps make synced lines (`{ at_ms, text }`, in time order, tags like `[ar:…]` skipped); other text is plain. 404 when it has none. Read on request rather than stored at scan, so existing libraries need no rescan and nothing is migrated.
- The full player gets a Lyrics button when the song has lyrics: synced lines light up as they're sung and stay centred, and tapping one plays from there; plain lyrics scroll.
- No online lyrics sources (content-neutral core: that would be an addon).
- Docs: the site's Music page, DESIGN.md, and the PRD's phone row (the web UI's phone layout in Capacitor).

## Capabilities

### New Capabilities

### Modified Capabilities
- `library-browsing`: song lyrics.
- `web-ui`: lyrics in the full-screen player.

## Impact

`crates/lithium-server`: `library/lyrics.rs` (new), `api/items.rs`, `api/mod.rs`, `tests/it/lyrics.rs`. `packages/api-client` (generated). `apps/web`: `components/player/LyricsPanel.tsx` (new), `components/player/NowPlaying.tsx`, `components/MediaPlayer.tsx`. `apps/site/src/content/media/music.yaml`, `DESIGN.md`, `docs/PRD.md`.
