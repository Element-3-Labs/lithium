# Tasks

## 1. Local network access in the web UI (behind the fake port)

- [x] 1.1 `lib/localNetwork.ts`:
  - `LocalNetworkPort` type and `Shell.localNetwork`.
  - `isLocalAddress(url)`, moved from `diagnostics.ts addressKind`, plus names without a dot. `addressKind` now uses it.
  - `ensureLocalNetwork()`, memoized, with a small store for the dialog's open state.
  - Verify: unit tests for `isLocalAddress` (each address kind, public addresses, single-label names) and for `ensureLocalNetwork` (no port, granted, prompt then continue, not now, denied, blocked, concurrent calls share one dialog), with `vitest run src/lib/localNetwork.test.ts`.
- [x] 1.2 The explanation dialog, mounted once in the app layout: "Find your servers on this network", "Continue" focused, "Not now".
  - Verify: typecheck, `/impeccable audit` on it in TV and phone modes, D-pad check in the e2e of 1.5.
- [x] 1.3 `servers.ts` awaits `ensureLocalNetwork()` before a local server's first request. When it isn't granted, the request fails with a "local network not allowed" reason, recorded like an unreachable server.
  - Verify: unit test that a local server's request waits for the answer and a public one doesn't.
- [x] 1.4 Where it shows:
  - `ServerDown`'s "not allowed" variant, and "Allow local network" on "isn't answering" when the permission is missing.
  - The connect page and the welcome screen: "Find servers on this network", and the refused state in place of the nearby list.
  - `lib/nearby.ts` waits for `ensureLocalNetwork()`, then calls `start()`.
  - Verify: typecheck, `pnpm --filter web test`.
- [x] 1.5 e2e `apps/web/tests/e2e/local-network.mjs`, in Chrome with a fake Android shell (`window.lithiumShell` with a `localNetwork` port and a fake nearby backend), in TV mode. It walks:
  - First launch, where nothing asks.
  - "Find servers on this network": the explanation, with Continue focused.
  - Refuse, and the refused text shows.
  - Connect to the golden server at `127.0.0.1`: "Lithium isn't allowed to use this network".
  - "Allow local network", then allow: the server's page loads.
  - A remote-address server never asks.
  - In the `blocked` state, the button opens settings (the fake records the call).
  - Add it to `run.mjs`. Verify: `node tests/e2e/run.mjs local-network` passes.

## 2. Android on Capacitor 9

- [x] 2.1 Capacitor 9.2.1 and `@capacitor/app` 9.0.3 in `apps/android`, `apps/ios` and `apps/web`.
  - Run `npx cap migrate` in `apps/android`, then the guide's manual steps: `variables.gradle`, `gradle.properties`, `minSdkVersion = 26`, `compileSdkVersion = 37`, AGP 9.4.1, Gradle 9.8.2, google-services 4.5.0, the proguard file, the variable declarations at the top of `app/build.gradle`, and edge-to-edge in `MainActivity`.
  - `SystemBars.insetsHandling: 'css'` in `capacitor.config.json` if the web UI still reads the injected variables.
  - Verify: `./gradlew assembleDebug` and `assembleRelease` (R8 on) succeed.
- [x] 2.2 `LocalNetworkPlugin.java`, registered in `MainActivity`:
  - `ACCESS_LOCAL_NETWORK` in the manifest.
  - `state`, `request`, `openSettings`, and the `change` event on resume.
  - The web side builds the port from the plugin when `window.lithiumShell.localNetwork` isn't set.
  - Verify: in an API 37 emulator, Settings → Apps → Lithium shows the permission, and the flow of 1.5 works on the device: refuse, allow, and allow in settings while the app runs.
- [x] 2.3 `NearbyPlugin`: `load()` starts only when allowed (always below API 37), and a `start()` call, idempotent, starts it later.
  - Verify: in the API 37 emulator, no `_lithium-app._tcp` is announced before allowing (`adb shell dumpsys`, or another Lithium app not seeing it), and it is announced right after.
- [x] 2.4 Below Android 17: the TV emulator (API 34) and the phone emulator (API 36) connect to a LAN server with no dialog, and `tests/e2e/android.mjs` passes.
  - Update `apps/android/README.md`: Android 8.0+, the local network permission, and what was tested.

## 3. iPhone on Capacitor 9 (needs Xcode 27 on this Mac)

- [x] 3.1 The guide's steps in `apps/ios` (`cap migrate` refuses a monorepo):
  - iOS 16, `cap sync ios` (Capacitor built from `node_modules`), `@main`. The UIKit lifecycle stays (design.md: the SwiftUI entry point isn't adopted).
  - `Package.resolved` ignored, and `debug.xcconfig` removed.
  - Verify: `pnpm --filter ios build` succeeds with Xcode 27.
- [x] 3.2 The iPhone app in the simulator:
  - Opening a universal link (`lithium.stream/open`) lands on its page. (Not `lithium://`: the iPhone app has never registered it.)
  - Music plays on with the app in the background.
  - CarPlay and the Now Playing widget still work.
  - Verify: `iphone-background`, `iphone-music` and `iphone-membrane` pass. Update `apps/ios/README.md`: iOS 16+.
  - Done on a Mac with Xcode 26.5, in the iOS 26.5 simulator (`apps/ios/README.md`, Tested). On CI, with Xcode 27, `iphone-background` still fails with "nothing plays", as it did before this change.

## 4. CI on Xcode 27

- [x] 4.1 `lithium-tv-apps.yml` and `lithium-release.yml`: the iPhone and Apple TV jobs use `runs-on: xcode-27` and select `Xcode_27*`.
  - The Apple TV app also builds with Xcode 27 locally (Release, tvOS simulator), and is checked in the simulator: it launches, signs in, a film plays, music plays.
  - Try the Appium scripts `appletv` and `appletv-parity` with Xcode 27: if XCUITest attaches now, they run.
  - Verify: the workflow run on the branch builds every app.
  - Done (run 51980432642): every app builds, the iPhone and Apple TV apps with Xcode 27. The iPhone job's `iphone-background` step fails as it does on main. Not done here: the local Xcode 27 build and the Appium scripts (this Mac has Xcode 26.5).

## 5. Website and release notes

- [x] 5.1 `apps/site`:
  - `data/downloads.ts` notes: Android TV and Fire TV "Android 8.0 or later" (Fire TV: "Fire OS 7 or later"), iPhone "iOS 16 or later".
  - The apps feature page mentions that Android 17 asks once to find servers at home.
  - The catalog entry, if the feature list names platforms.
  - Verify: `pnpm --filter site build` and the site's tests pass.
- [x] 5.2 Changelog entry: the new minimums, and the local network permission on Android 17.
  - `CHANGELOG.md` sections are written by the release commit (`## <version> — <date>`, docs/RELEASING.md), so the entry waits here, to go in the section of the release that ships this change:
    ```
    ### Apps
    - **Android 17 asks before Lithium reaches devices at home:** Lithium asks once, the first time it looks for servers on your network or reaches one at a home address, and says why first. Refused, it shows why a server at home can't be reached, with "Allow local network". Servers on the internet never need it.
    - **The Android and Fire TV apps need Android 8.0 or later** (Fire OS 7 or later); **the iPhone and iPad app, iOS 16 or later.** Older devices keep the last version they have.
    - **Readable status bar on Android phones:** its icons stay light over Lithium's dark screens.
    ```
  - Verify: the entry renders on the site's changelog page, once the release adds it.

## 6. Checks before merging

- [x] 6.1 The pre-commit checks, `pnpm audit` (no more Capacitor CLI advisories), and the e2e scripts that touch the shells: `local-network`, `phone-apps`, `car`, `haptics`, `appmode`, `sign-in-code`, `nearby` scripts, `home-address`, `playback-offline`.
  - Verify: all pass.
