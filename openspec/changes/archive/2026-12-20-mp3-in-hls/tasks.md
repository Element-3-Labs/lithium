# Tasks

## 1. Server

- [x] 1.1 `playback/decide.rs`: when converting to HLS, MP3 is left out of the client's copyable audio codecs (next to the FLAC rule for Apple's player).
- [x] 1.2 Unit test `mp3_is_never_copied_into_hls`: an Xvid/MP3 AVI in Chrome gets converted audio; a plain MP3 still plays directly.

## 2. e2e

- [x] 2.1 `apps/web/tests/e2e/video-skip.mjs` (runner entry `video-skip`: eight one-minute Xvid/MP3 AVIs): Shuffle the library, the first video plays, Next seven times quickly, the last one plays.
