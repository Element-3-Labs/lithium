## 1. Server
- [x] 1.1 Migration: `items.trailer_key`, `items.trailer_path`; matched movies' and shows' details due again
- [x] 1.2 TMDB details read `videos` (server language, then English) into `trailer_key` (core `trailerOf`'s rule)
- [x] 1.3 Scanner: trailer files go to their title's `trailer_path`, not `media_files`; unit tests on the names
- [x] 1.4 `ItemDetail.trailer`
- [x] 1.5 `tools`: yt-dlp downloaded on first use for the platform, updated on failure (once a day)
- [x] 1.6 `POST /items/{id}/trailer` (prepare: local as is / FFmpeg / yt-dlp) and `GET /items/{id}/trailer.mp4` (ranges), access as the item, 2 GB cache
- [x] 1.7 Integration tests: a local trailer is not a copy and is served; access; a fake yt-dlp prepares a YouTube one

## 2. Web
- [x] 2.1 Watch trailer in the title header (phones: its "⋯"), movies and shows
- [x] 2.2 `TrailerPlayer` plays a file (`trailer.mp4`) too

## 3. Apple TV
- [x] 3.1 Watch trailer on the title page; a full-screen trailer player (Play/Pause, Menu closes); "can't play here" on failure

## 4. Checks
- [x] 4.1 e2e `trailer.mjs`: a movie with a local trailer: one file, Watch trailer plays it; a TMDB one opens the YouTube player
- [x] 4.2 `appletv.mjs`: Watch trailer plays, Menu returns (written; not run here: Appium is broken on this Mac)
