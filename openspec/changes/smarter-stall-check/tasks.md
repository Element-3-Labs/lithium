## 1. Core
- [x] 1.1 `loadWatch.stuck(loaded, end, position)`: stuck only under 30 s ahead; unit test with the Apple TV's case
- [x] 1.2 `RECONNECT_SHOWN_MS` (5 s)

## 2. Players
- [x] 2.1 Web: "Reconnecting…" only when the server is out of reach that long; the load watch gets the playing point
- [x] 2.2 Apple TV: the same

## 3. Checks
- [x] 3.1 e2e `apps/web/tests/e2e/playback-stuck.mjs`, `playback-offline.mjs`, `playback-audio.mjs`, `player.mjs`
