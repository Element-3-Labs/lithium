## 1. Web UI
- [x] 1.1 `spatialNav.ts`: holding Up clicks the song bar's expand button (`[data-expand]`) once after `HOLD_MS`; its repeats are swallowed
- [x] 1.2 Unit tests in `tests/spatialNav.test.ts`: opens once; without a song's bar, held Up keeps moving
- [x] 1.3 e2e: `tests/e2e/now-playing.mjs` holds Up on the album page and checks a short Up doesn't open it

## 2. Apple TV
- [ ] 2.1 Same gesture in the Apple TV app (handed to the session that owns `apps/appletv`, with the hold-Down fixes)
