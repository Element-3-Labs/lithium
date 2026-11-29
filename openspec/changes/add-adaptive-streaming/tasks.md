# Tasks

## 1. Decision and commands

- [x] 1.1 Config (`ffmpeg`, `hardware_acceleration`, `max_transcodes`), `MediaInfo` subtitle/image flags; verify config tests
- [x] 1.2 `playback/decide.rs` with table tests (direct, remux+FLAC, HDR→tonemap, 4K HDR copy, cap→720p, non-default audio→remux, image subtitle→burn, music)
- [x] 1.3 `playback/command.rs` FFmpeg argument builder with unit tests, and `encoders.rs` detection

## 2. Sessions and API

- [x] 2.1 Session manager (start/replace/limit/touch/reap/stop/shutdown) and routes (POST playback, master/index/segments, file, subtitles, DELETE, system/transcoding); verify integration tests with FFmpeg (remux to FLAC, transcode H.264, VTT, 404, reap, 503)

## 3. Web player

- [ ] 3.1 `detectCapabilities`, hls.js, MediaPlayer on sessions with offset timeline, seek, audio/subtitle/quality menus, method in Advanced; verify unit tests and e2e (MKV with AC3 plays with audio, seek, track switch, subtitles)

## 4. Docs and checks

- [ ] 4.1 Document streaming in the READMEs; verify the user's 4K HDR AC3 MKV plays with sound in Chrome; CI green
