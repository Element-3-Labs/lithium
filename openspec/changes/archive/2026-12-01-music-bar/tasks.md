## 1. Server
- [x] 1.1 `length` on items: the newest file's probed duration (unit test in `api/items.rs`)
- [x] 1.2 Continue watching leaves out songs
- [x] 1.3 Regenerate the api-client

## 2. Music bar
- [x] 2.1 `lib/music.ts`: the queue store (`playTrack`, `step`, `isCurrent`, `musicToggle`), with unit tests
- [x] 2.2 MediaPlayer draws audio as a bar (no dialog, no focus or key capture, previous/next, songs start over)
- [x] 2.3 `MusicBar` in the default layout; pages leave room for it

## 3. Album and music pages
- [x] 3.1 Track rows: one control each, play/pause, current track marked, length
- [x] 3.2 Album Play button
- [x] 3.3 Song addresses and tiles open the album
- [x] 3.4 No "watched" for music: actions, marks, counts, progress, library filter and sort label

## 4. Checks
- [x] 4.1 e2e `tests/e2e/music.mjs` (Chrome, WebKit)
