# Tasks

## 1. Spike

- [x] 1.1 Validate FFmpeg arguments for copy and transcode restarts and player behaviour (S1–S5). Verify: results recorded in design.md.

## 2. Keyframe index

- [ ] 2.1 Migration `00NN_keyframes.sql` (the next free number when built) (`media_files.keyframes`). Add `playback/keyframes.rs` with `parse` and `read`, and a keyframes job in the analysis worker (`src/analysis.rs`: after media info, before thumbnails; a prioritized file skips the playback pause). Verify: unit tests for `parse` (keyframes kept, `N/A` skipped, sorted, deduped); an integration test that the analysis worker fills `keyframes` for a scanned sample file (FFmpeg harness).

## 3. Segment logic

- [ ] 3.1 `playback/segments.rs`: `boundaries`, `segment_at`, `playlist`, `next`, `throttle` (pure). Verify: unit tests for an exact playlist string, the last segment's length, a GOP longer than 4 s and `TARGETDURATION`, every `next` case, and throttle hysteresis.

## 4. FFmpeg runs

- [ ] 4.1 `command::hls_args` takes the VOD run (`run: Option<usize>` plus boundaries) and adds the copy/transcode restart arguments from design.md; EVENT stays as it is. Verify: unit tests for copy at segment 12, transcode at segment 3 (`-ss 12`, `expr:gte(t,n_forced*4)`, `init-3.mp4`), the first run writing `init.mp4`, and existing EVENT tests unchanged.

## 5. Sessions

- [ ] 5.1 `session.rs`: `offset`, `boundaries`, `decision`, produced/requested/first counters, restart lock, `spawn_run`/`restart` (with the seek-landing probe for copy), the two-stage reaper for VOD sessions, and produced tracking. Verify: `cargo test` passes; integration test in task 6.
- [ ] 5.2 Throttling: SIGSTOP/SIGCONT under `cfg(unix)`, no-op elsewhere with a `shortcut:` comment; a segment request resumes first. Verify: integration test that a long conversion is paused once far ahead (short thresholds in the test transcoder).

## 6. API

- [ ] 6.1 `stream.rs`: the session URL is `index.m3u8`; VOD playlist; segment handler (serve/wait/restart); `offset` in the response; subtitles shifted by `offset`; `prioritize` when a remux lacks keyframes. Torrent sessions in `api/downloads.rs` stay EVENT. Regenerate the API client types (only this change's lines). Verify: `tests/transcode.rs` updated and extended — full-length playlist from the start, a far segment triggers a restart and is served, seeking back serves from disk without a restart, a paused session resumes after the conversion was stopped, and VTT timing in VOD and EVENT.

## 7. Client

- [ ] 7.1 `apps/web/src/components/MediaPlayer.tsx` uses `session.offset` and the hls.js config (buffer 60/30, 30 s fragment wait, no forced `startPosition`); `apps/appletv/src/app/play/[file].tsx` uses `session.offset`, and `apps/appletv/src/player/Player.tsx` gets `preferredForwardBufferDuration`; `apps/android` `PlayerActivity` already buffers 30–60 s. Verify: `pnpm lint && pnpm typecheck && pnpm test`.

## 8. End-to-end

- [ ] 8.1 On the 8730 server, in the desktop app and in Chrome: *1917* (remux) and Cloverfield (transcode) show the full length, start at a resume point, seek to 1h30 (restart in the log), seek back (no restart), pause 5 min then resume, change audio (keeps position), subtitles in sync, throttle pause/resume in the log. Verify: notes in this file.
