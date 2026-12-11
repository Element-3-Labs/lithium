# Tasks

## 1. Web UI: shells that aren't TVs

- [x] 1.1 `lib/connection.ts`:
  - `Shell` gains `platform: 'ios'` and an optional `form: 'phone' | 'tablet' | 'tv'`;
  - `shell()` keeps `window.lithiumShell` first; for a Capacitor iOS shell it returns `{ platform: 'ios', tv: false }`;
  - `deviceName()` gives "iPhone", "iPad", "Android phone", "Android tablet" or "Android TV".
  Verify: vitest `lib/connection.test.ts` covers each shell and form, and `pnpm --filter web exec vitest run src/lib/connection.test.ts` passes.
- [x] 1.2 Check that nothing else assumes "Capacitor means TV" (grep `getPlatform`, `shell()?.platform === 'android'`). Android-only native bridges (`nativePlayer`, Cast, Nearby, Speech) stay on for Android phones; iOS gets none of them. Verify: `pnpm typecheck && pnpm test` passes.
- [x] 1.3 e2e `apps/web/tests/e2e/phone-apps.mjs`, in Chrome with phone emulation:
  - with a fake `window.lithiumShell` for iOS and for an Android phone, check that the tab bar shows, TV mode is off, and signing in with an address and token lands on Home;
  - check that Settings → Devices names the device "iPhone" / "Android phone".
  Verify: `cd apps/web && node tests/e2e/run.mjs phone-apps` passes.

## 2. Android: one APK for TVs, phones and tablets

- [x] 2.1 `MainActivity`:
  - work out `tv` (`UiModeManager` television mode, or the `android.software.leanback` feature) and `form` (smallest width ≥ 600 dp means a tablet);
  - inject `window.lithiumShell` before page scripts (AndroidX WebKit `addDocumentStartJavaScript`; fallback `evaluateJavascript`).
  Allow rotation on phones; keep landscape on TVs. Verify: `pnpm --filter android build` succeeds. On an Android phone emulator the UI shows the tab bar; on an Android TV emulator it starts in TV mode.
- [x] 2.2 `MediaSessionPlugin` (Java):
  - a `mediaPlayback` foreground service with a `MediaSessionCompat` and a `MediaStyle` notification (artwork, title, artist, play/pause, previous, next, seek);
  - methods `update({ title, artist, album, artwork, playing, position, duration, actions })` and `stop()`, and an `action` event back to JS;
  - manifest: `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `POST_NOTIFICATIONS`, and the service with `foregroundServiceType="mediaPlayback"`.
  Verify: the APK builds. On an emulator, music keeps playing with the screen off and the notification's buttons act.
- [x] 2.3 `lib/mediaSession.ts` mirrors its `NowPlaying` to the plugin on Android (throttled position updates; `stop()` when nothing plays) and maps `action` events to the same handlers as `navigator.mediaSession`. On Android 13+ it asks for notifications the first time music plays. Verify: a vitest with a fake plugin checks the calls for play, pause, next, a live station without seek, and stop.
- [x] 2.4 `apps/android/README.md`: phones and tablets, background music, how to run on a phone. Verify: the README describes the phone build and what has been tested.

## 3. iOS app

- [x] 3.1 `apps/ios`:
  - `package.json` (`@capacitor/core`, `@capacitor/ios`, `@capacitor/cli`; scripts `sync` and `open`);
  - `capacitor.config.json` (`appId: computer.lithium.app`, `appName: Lithium`, `webDir: ../web/dist`);
  - `npx cap add ios`, the app icon from the web's logo, and a launch screen in the ground colour.
  Verify: `pnpm --filter ios sync` succeeds and `xcodebuild -sdk iphonesimulator` builds.
  Status: done; `pnpm --filter ios build` (sync and xcodebuild) succeeded on 2026-12-11 with Xcode 26.5's iOS 26.5 platform.
- [ ] 3.2 `Info.plist`:
  - `NSAppTransportSecurity` with `NSAllowsLocalNetworking` and `NSAllowsArbitraryLoadsInWebContent`;
  - `NSLocalNetworkUsageDescription`;
  - `UIBackgroundModes: audio`.
  `AppDelegate` sets the `AVAudioSession` category to `.playback`. The web view allows inline playback, Picture in Picture and AirPlay. Verify: in the iOS simulator, connecting to `http://<this Mac's address>:<port>` and signing in work.
  Status (2026-12-11): the app installs and opens on an iPhone 17 Pro simulator (iOS 26.5) at "Welcome to Lithium", in the phone layout. Connecting and signing in need typing in the simulator: not done yet.
- [x] 3.3 `apps/ios/README.md`: build, run on a device (pick a team in Xcode's Signing tab, Developer Mode on the iPhone), and what has been tested. Verify: the README lists the steps.

## 4. CI, docs and device checks

- [x] 4.1 `.github/workflows/lithium-tv-apps.yml`: an `ios` job builds for the iOS simulator and uploads the `.app`. The `lithium-ci` path filters include `apps/ios/**`. Verify: the workflow file passes `actionlint`, if installed. Otherwise review the YAML by eye; the first CI run on `main` confirms it.
- [x] 4.2 Website: the apps page lists iPhone/iPad and Android phones as "build it yourself for now". `docs/PRD.md` §8.1 moves phones from "later" to in progress. Verify: `pnpm --filter site build` passes.
- [ ] 4.3 On a real iPhone with this Mac's server:
  - sign in, play an album, and lock the phone: the music keeps playing and the lock screen shows its controls;
  - play a film to AirPlay or in Picture in Picture.
  If the lock screen shows no controls, add the native Now Playing fallback (design decision 5) before this task is done. Verify: the results are written in `apps/ios/README.md` under "Tested".
- [ ] 4.4 On an Android phone (emulator or device): the same checks, plus Chromecast. Verify: the results are written in `apps/android/README.md`.
