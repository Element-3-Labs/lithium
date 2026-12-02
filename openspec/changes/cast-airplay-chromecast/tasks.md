# Tasks

## 1. Server: the LAN address and LAN URLs
- [x] 1.1 `GET /cast/lan`: the request's `Host` when it is private, else the outbound private IPv4 and the listening port, else `null`; `null` for remote accounts. Verify with unit tests of the private-address check (RFC 1918, link-local, loopback, public) and an integration test in `tests/it/cast.rs`.
- [x] 1.2 `PlaybackRequest.lan`: session and subtitle URLs prefixed with the LAN base. Verify with an integration test: a session asked with `lan: true` has absolute URLs that play through the session, and one without it is unchanged. Then run `pnpm generate:api` and `pnpm typecheck`.

## 2. Web: drivers
- [x] 2.1 Refactor `lib/cast.ts` into target kinds and drivers, with today's Lithium-screen casting as the first driver. `CastBar` shows only the controls the driver has. Verify that the e2e `cast.mjs` still passes in Chrome, and with unit tests of the dispatch.
- [x] 2.2 Sender-side progress for device drivers (every 10 s, on pause and stop). Verify with a unit test using a fake driver.

## 3. AirPlay
- [ ] 3.1 Spike: does the macOS desktop app's WKWebView (Tauri 2) offer `webkitShowPlaybackTargetPicker`? Enable it if a setting allows it. Record the result in design.md. Verify by hand in the desktop app.
- [ ] 3.2 The AirPlay driver and picker entry (WebKit only, LAN address required, `APPLE` capabilities, `lan: true`). Verify with unit tests for when the entry is offered and for the state mapping, and by hand from Safari to an Apple TV or a Mac with AirPlay Receiver on: play, pause, seek, volume, stop, and progress saved.

## 4. Google Cast
- [ ] 4.1 A `CHROMECAST` profile in `packages/core` (plus the receiver's reported 4K/HEVC). Verify with unit tests against the decision.
- [ ] 4.2 The Web Sender SDK, loaded on demand in Chrome, and the Google Cast driver (load with metadata, start and WebVTT tracks; play/pause, seek, volume, subtitles; audio through a new session; the session's end clears the bar). Verify with unit tests on the state mapping against a fake `RemotePlayer`, and by hand from Chrome to a Chromecast.
- [ ] 4.3 Chrome on Android: the Remote Playback driver. Verify by hand from Chrome on an Android phone.

## 5. Android app
- [ ] 5.1 `CastPlugin` in `apps/android` (Cast framework, Default Media Receiver; `available`, `pick`, `load`, controls and the `state` and `ended` events), not offered on the TV variants. Wire it in `lib/cast.ts`. Verify with `./gradlew assembleDebug`, `pnpm typecheck`, and by hand on an Android phone to a Chromecast.

## 6. Checks
- [ ] 6.1 Full pre-commit checks (`cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`, `pnpm typecheck && pnpm test`), e2e `cast.mjs` in Chrome and WebKit, and `/impeccable audit` on the picker and bar. Verify that all pass.
