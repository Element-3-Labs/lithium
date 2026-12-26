# Tasks

## 1. The read-ahead proxy (Swift)

- [x] 1.1 `apps/appletv/modules/read-ahead/` (Expo module `ReadAhead`: `start() -> port`, `held(session, position) -> seconds`, `stop(session)`): NWListener on 127.0.0.1, path-preserving proxy, playlists passed through and parsed, segments cached with in-order prefetch (10 min / 1 GB, 2 at a time, retries), eviction behind, cache cleared at start and on stop. Verify: tvOS simulator build of the app
- [x] 1.2 `apps/appletv/src/lib/readAhead.ts` (`url`, `held`, `stop`, fallback when the module is missing), with a unit test of the URL mapping; `src/player/Player.tsx` and `app/play/[file].tsx` use it for HLS sessions and stop it on close. Verify: `pnpm --filter appletv exec vitest run`, `pnpm typecheck`

## 2. iPhone app

- [x] 2.1 The same Swift as a Capacitor plugin in `apps/ios/ios/App/App/` (comment naming the other copy); `apps/web/src/lib/readAhead.ts` maps the native-HLS URL on the iPhone app and stops it on close. Verify: `pnpm --filter ios build`, `node tests/e2e/run.mjs iphone-video-read-ahead` (new: plays a converted film in the iOS simulator; over 2 minutes loaded ahead within a minute of play, then 60 s of play while the server holds segments). The web view's `<video>` is `crossOrigin`, so the cache answers with CORS headers (and a preflight)

## 3. Android TV

- [x] 3.1 `PlayerActivity.java`: `DefaultLoadControl` 30 s / 600 s, 200 MB target. Verify: the Android build

## 4. Walk it

- [x] 4.1 e2e `apps/web/tests/e2e/appletv-read-ahead.mjs`: the Apple TV app in the simulator plays a converted film from a test server; the server's log shows segments requested well ahead of the position (over 2 minutes within a minute of play), then the server pauses segment answers for 60 s and the playback position keeps moving. If the Apple TV harness can't run here, say so: the change isn't done until it has.

## 5. Website and checks

- [x] 5.1 Website: Apple TV / streaming point "plays on through network hiccups: up to 10 minutes loaded ahead"; catalog entry. Verify: `pnpm --filter site build`
- [ ] 5.2 Pre-commit checks.
