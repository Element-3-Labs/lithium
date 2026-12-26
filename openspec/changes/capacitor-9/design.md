# Design

## Context

- Both Capacitor apps (`apps/android`, `apps/ios`) bundle the same web build. That build includes one `@capacitor/core`, which has to match each app's native side, so the two apps move to 9 together.
- Android starts nearby discovery in `NearbyPlugin.load()`, as the app opens: it registers `_lithium-app._tcp`, browses `_lithium-app._tcp` and `_lithium._tcp`, and listens on a socket for `/offer` and `/request`.
- Every request to a server goes through `apps/web/src/lib/servers.ts`. Each server has one base URL. `lib/diagnostics.ts` `addressKind()` already tells a local address from a remote one.
- Native features reach the web UI as ports on the shell (`car`, `audio`). A port comes from `window.lithiumShell` when one is set (e2e scripts set fakes there), else from the Capacitor plugin (`lib/car.ts`).
- Android 17 local network protection (developer.android.com/privacy-and-security/local-network-permission):
  - It applies to apps targeting API 37.
  - `ACCESS_LOCAL_NETWORK` is a runtime permission in the `NEARBY_DEVICES` group. Someone who already granted another permission in that group isn't asked again.
  - WebView traffic inherits the app's state. Blocked TCP connections usually time out, and UDP fails with `EPERM`.
  - Connections to `NsdManager` picker results are exempt.
- Xcode 27 is on GitHub's `xcode-27` runner label. `macos-26` only has Xcode 26.x.

## Goals / Non-Goals

**Goals:**
- One place decides whether a request needs the local network: the web UI's address check, before the request leaves.
- The permission flow is testable in Chrome through a fake port, as the car and audio ports are.

**Non-Goals:**
- Telling a refused connection apart from a down server at the socket level (`android_getnetworkblockedreason` is NDK-only). The UI uses the permission state together with the address instead.

## Decisions

### A `LocalNetwork` Capacitor plugin with four calls
In `apps/android`, `LocalNetworkPlugin` declares `@Permission(alias = "localNetwork", strings = ACCESS_LOCAL_NETWORK)`:
- `state()` answers `granted`, `prompt`, `denied` or `blocked`. Below API 37 it always answers `granted`.
- `request()` runs Capacitor's `requestPermissionForAlias` and answers the new state.
- `openSettings()` opens `ACTION_APPLICATION_DETAILS_SETTINGS`.
- A `change` event fires on resume when the state changed, so allowing it in Android's settings takes effect without a restart.

Android doesn't say "won't ask again" directly. The plugin answers `blocked` when the permission is refused, the app has asked before (a `SharedPreferences` flag), and `shouldShowRequestPermissionRationale` is false.

Alternative considered: `NsdManager` with `FLAG_SHOW_PICKER`, which needs no permission. Rejected: it doesn't cover servers added by address or the app announcing itself (see proposal, Non-goals).

### The web UI asks, at the moment of need
`lib/localNetwork.ts` holds the port and `isLocalAddress(url)`. That function is `addressKind() === 'lan'`, plus names without a dot, and it moves to that file so both use it. `ensureLocalNetwork()` is memoized while a request is pending:
- With no port (any other platform) or `granted`, it resolves at once.
- With `prompt`, it opens the explanation dialog. "Continue" calls `request()`. "Not now", or Back, counts as refused for this session.
- With `denied` or `blocked`, it resolves without asking.

`servers.ts` awaits it before the first request to a local server. When it isn't granted, the request isn't sent: it fails as a "local network not allowed" error, which the API client records like an unreachable server, with that reason. The nearby backend calls it before `state()`, and the welcome screen's "Find servers on this network" calls it too.

Alternative considered: asking at launch. Rejected, because the person chose "when needed", and a remote-only person would be asked for nothing.

### Nearby starts on demand
`NearbyPlugin.load()` starts discovery only when it already holds the permission (and always below API 37). A new `start()` call, idempotent, starts it later, and the web nearby backend calls it once it is allowed.

### Refusal surfaces where the server is
`ServerDown` gets a "local network not allowed" variant for local servers. Its text is "Lithium isn't allowed to use this network", and its button is "Allow local network": it asks again, or opens settings when `blocked`. The plain "isn't answering" text for any server also offers that button when the permission is missing, which covers names that resolve to home addresses. The connect page and welcome screen show the same variant in place of the nearby list.

### The explanation dialog
The dialog uses the app's existing `Dialog` component. Its title is "Find your servers on this network". Its text says Lithium needs Android's permission to reach servers and devices at home, and that servers on the internet don't need it. It has "Continue" (focused, `data-arrival`) and "Not now". It works with the D-pad, and Back closes it.

### Capacitor 9 migration
- Run `npx cap migrate` in each app, then do by hand what it skips:
  - Android: `variables.gradle` values from the 9.0 guide, `gradle.properties` cleanups, `minSdkVersion = 26`, `compileSdkVersion = 37`, and edge-to-edge (`EdgeToEdge.enable`) in `MainActivity` and `PlayerActivity`. `PlayerActivity` is full screen already, so it is only checked.
  - iPhone: iOS 16, Capacitor built from `node_modules` (`CapApp-SPM`, `Package.resolved` ignored), `debug.xcconfig` and `CAPACITOR_DEBUG` removed, and `@main` in place of `@UIApplicationMain`.
  - The iPhone keeps its UIKit lifecycle (`AppDelegate`, `SceneDelegate`, `MainViewController` as a `CAPBridgeViewController`), not the guide's SwiftUI entry point. Capacitor 9's library still provides `CAPBridgeViewController` and the scene proxy, and the SwiftUI `App` is the new project template. Lithium moves its one page between the phone's window and CarPlay's (`PageWindow`), which a SwiftUI `WindowGroup` would own instead: the rewrite would put CarPlay and background music at risk for no change people see. Checked by building and running the iPhone e2e scripts on Capacitor 9. If a later Capacitor drops the UIKit path, the move is its own change.
- `@capacitor/core` 9 in `apps/web`.
- CI: the iPhone and Apple TV jobs move to `runs-on: xcode-27`, and their Xcode selection to `Xcode_27*`.

## Risks / Trade-offs

- [The TV permission dialog behaves differently, or doesn't exist on some Android TV builds] → `request()` resolves with whatever state results. A TV that never shows it reports `blocked`, and the button opens settings.
- [A server name resolving to a home address isn't detected, so the first request times out] → "isn't answering" offers "Allow local network" when the permission is missing.
- [Edge-to-edge shifts the phone layout under the system bars] → The web UI already pads with `env(safe-area-inset-*)`, and `SystemBars.insetsHandling` is set to keep the CSS behaviour. Checked in the phone emulator.
- [Another session is editing `apps/ios/.../SceneDelegate.swift` right now] → Apply the iOS part after its work lands, and carry its code into the new entry point.
- [Xcode 27 changes how the Apple TV app builds] → Build the Apple TV app with Xcode 27 in the same change, and check it in the simulator.

## Migration Plan

- The release notes say Android 8.0+ and iOS 16+. Google Play and the Amazon Appstore keep serving the last compatible release to older devices.
- Rollback: revert the change. The permission declaration does nothing on a build that targets API 36.
