# Tasks

## 1. Foundations

- [x] 1.1 Add migration `0005_playback.sql` (`media_files.probe`, `user_item_state`) and the `ffprobe` config setting (file/env/flag); verify config tests cover the new key and migration tests pass
- [x] 1.2 Install FFmpeg in CI and add a test helper that generates a short sample video with ffmpeg (skips when ffmpeg is missing); verify the helper works locally

## 2. Streaming and media info

- [x] 2.1 Implement `GET/HEAD /files/{id}/stream` with ServeFile, access checks, missing-file rescan; verify tests: full body, 206 range with Content-Range, 416, HEAD headers, mkv content type, hidden library 404, deleted file 404 + scan requested
- [x] 2.2 Implement ffprobe normalization and `GET /files/{id}/info` with caching, 503 without ffprobe, 422 for non-media; verify tests with the generated sample (codecs, size, duration), a single probe run, unit tests for HDR detection

## 3. Playback state

- [x] 3.1 Implement progress, watched/unwatched (recursive for parents), user state and unwatched counts in item responses; verify tests: per-user isolation, 90% rule, season marked watched, unwatched count, invalid values 400, non-playable 400
- [x] 3.2 Implement `GET /me/continue`; verify tests: ordering, watched items excluded, hidden libraries excluded

## 4. Docs and integration check

- [ ] 4.1 Document streaming, media info, playback state and the ffprobe setting in the server README; verify by playing a sample through the running binary with curl range requests and ffprobe output
- [ ] 4.2 Verify `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test` pass and CI is green
