# Tasks

## 1. Shared
- [x] 1.1 `loadWatch` in `packages/core/src/playerTime.ts`, with tests.

## 2. Apps
- [x] 2.1 Apple TV `app/play/[file].tsx`: checked on each progress tick while playing; reset on pause, a new session, a seek.
- [x] 2.2 Web `components/MediaPlayer.tsx`: in the one-second playback watch, converted streams only.

## 3. Server
- [x] 3.1 `lan_base` uses the listening port when the `Host` has none (`api/cast.rs`, `api/stream.rs`), with its test.

## 4. Website
- [x] 4.1 Catalog "Plays through a bad connection", the streaming feature page.

## 5. Checks
- [x] 5.1 e2e `apps/web/tests/e2e/playback-stuck.mjs` (and `playback-offline.mjs`).
- [x] 5.2 `cargo clippy`, cast tests, `pnpm typecheck && pnpm test`.
