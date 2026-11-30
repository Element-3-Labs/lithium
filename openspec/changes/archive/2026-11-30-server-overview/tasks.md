# Tasks

## 1. Server
- [x] 1.1 Migration `0030_overview.sql`: `plays` table, `media_files.probe_error`. `AudioStream.profile`. The analysis worker probes files without media info. Verify: `cargo test`.
- [x] 1.2 Plays recording in `playback::progress`, with a `plays::advance` unit test. Verify: `cargo test`.
- [x] 1.3 `GET /stats` and `GET /stats/activity` (admin), with `tests/stats.rs`. Verify: `cargo test --test stats`.

## 2. Web
- [x] 2.1 Overview pill and page: tiles, now playing, plays chart, libraries, disks, quality, most watched, insights, recently added, needs attention. Verify: typecheck, unit tests for helpers, and `tests/e2e/overview.mjs` in Chrome and WebKit.
