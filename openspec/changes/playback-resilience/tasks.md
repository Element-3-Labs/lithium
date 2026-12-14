## 1. Benchmark
- [x] 1.1 `tests/e2e/lib/network.mjs`: conditions (throttle, flaky, tunnel, offline), a probe on media elements, measures, `bench.md`/`bench.json` and `bench-history.jsonl`
- [x] 1.2 Fixture: a 6-minute 1080p film at 8 Mb/s and a 4-song album (`benchMedia()`)
- [x] 1.3 e2e `playback-direct.mjs`, `playback-converted.mjs` (shared `lib/videoBench.mjs`), `playback-audio.mjs`, `playback-offline.mjs`, each with pass bars
- [x] 1.4 CI keeps `runs/playback-*/bench.*` on every run

## 2. Core and server
- [x] 2.1 `packages/core/src/recovery.ts`: backoff, failure kinds, auto-quality steps, tests
- [x] 2.2 1 Mb/s preset; `cap_height` 480p from 1.5 Mb/s else 360p
- [x] 2.3 A finished conversion is kept 10× the idle limit; server tests

## 3. Web player and music
- [x] 3.1 hls.js buffer and retry policies; one `recover()` path; watchdog; keep-alive while paused; resume on comeback
- [x] 3.2 Auto quality down and up
- [x] 3.3 Progress: 5xx queued, flushed on comeback
- [x] 3.4 Songs held whole in memory (converted ones too: their HLS parts joined); a failed song is skipped

## 4. Keep offline
- [x] 4.1 Catalog before the progress flush; `localSession` waits for it
- [x] 4.2 `createWritable` check
- [x] 4.3 Android `OfflinePlugin` (native downloads, loopback server)
- [x] 4.4 iOS background URLSession
- [x] 4.5 Cold start in a tunnel: sign-in check limited to 8 s, the signed-in user kept on the device, kept details used at once for a server out of reach
- [x] 4.6 Servers out of reach probed every 10 s; queued progress sent on comeback, one flush at a time; timeouts on manifests and progress saves

## 5. Apple TV
- [x] 5.1 Buffer 600 s, recovery, keep-alive, queued progress

## 6. Checks
- [x] 6.1 Benchmark before and after; existing e2e (`player`, `offline`, `stopped-session`, `queue`, `server-down`, `play-menu`, `cast`)
- [x] 6.2 Android and iOS builds compile
