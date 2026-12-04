# Tasks

## 1. Server
- [x] 1.1 Request choices; per-file audio and subtitle selection; extra audio tracks in the copy (stream-specific args, default first); copy key and version include the choice
- [x] 1.2 Subtitles as cached WebVTT with signed links in the leaf; `preparing` while extracting
- [x] 1.3 `POST /offline/items/{id}/choices`; tests (two languages, DTS → AAC, subtitles, original as it is)

## 2. Web
- [ ] 2.1 Root choices; manifest request; subtitle files downloaded and removed with their video
- [ ] 2.2 The dialog (audio, subtitles, quality, size), pre-filled and remembered; "Change languages…"
- [ ] 2.3 Offline playback: kept audio tracks and subtitles in the player

## 3. Checks
- [ ] 3.1 e2e: keep a movie with two languages and subtitles, play it offline
