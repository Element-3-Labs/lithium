## 1. Server

- [x] 1.1 `dlna.rs`: services by device (Sonos's embedded MediaRenderer), ZoneGroupTopology, room names, speaker kind, Sonos groups from `GetZoneGroupState`
- [x] 1.2 Music DIDL: `musicTrack`, artist, album, cover, duration, escaped
- [x] 1.3 Music profile: direct per declared MIME, else progressive FLAC or MP3 (`decide.rs`, `command.rs`, `stream.rs`); a track's session poster is its album cover
- [x] 1.4 Queue: `CastPlay.queue`, advance at the end, `next`/`previous`/`jump` controls, index in `cast.state`; speakers refuse video
- [x] 1.5 `LITHIUM_DLNA_RENDERERS` for tests; regenerate the API client
- [x] 1.6 Integration tests in `tests/it/dlna.rs` with stub renderers

## 2. Web

- [x] 2.1 `CastButton.tsx`: speaker kind and icon, speakers hidden for video, DLNA only for music
- [x] 2.2 Music bar "Play on…" hands the queue over; `CastBar.tsx` shows the track, Previous, Next and the queue

## 3. Checks

- [x] 3.1 e2e `cast-speaker.mjs` with a stand-in Sonos in `run.mjs`
- [x] 3.2 Pre-commit checks, e2e `cast-speaker cast player queue`
