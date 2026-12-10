# Design

## Context

- The web UI already has a phone layout: `components/TabBar.tsx`, the full-screen music player. It also has `lib/mediaSession.ts`, which feeds `navigator.mediaSession` and the desktop tray from one `NowPlaying` state. AirPlay goes through `webkitShowPlaybackTargetPicker` (`components/CastButton.tsx`).
- `lib/connection.ts` `shell()` detects app shells: `window.lithiumShell`, Capacitor, Tauri. It treats any Capacitor Android as `{ platform: 'android', tv: true }`. App mode (`mode === 'app'`) means a server address plus a device token. The other shells already use this flow.
- `apps/android` is Capacitor 8. Its manifest already allows phones (leanback and touchscreen are not required) and cleartext traffic. It has `NativePlayerPlugin` (ExoPlayer), `CastPlugin` (Chromecast), `NearbyPlugin` and `SpeechPlugin`.
- The server answers CORS for any origin, so `capacitor://localhost` (iOS) and `http://localhost` (Android) both work.

## Goals / Non-Goals

**Goals:**
- An iOS app a developer can run on their own iPhone or iPad from Xcode.
- The same Android APK works on phones, tablets and TVs.
- Background music with system controls on both.

**Non-Goals:**
- Store distribution.
- Live Activities.
- A native music engine.
- Offline copies on phones.

## Decisions

1. **iOS shell in its own folder, `apps/ios`.** It has its own `capacitor.config.json` (`appId: computer.lithium.app`, `webDir: ../web/dist`) and `@capacitor/ios`.
   - *Alternative:* add iOS to `apps/android` and rename the folder `apps/mobile`. Rejected: it renames a TV app's paths in CI and docs for no gain. Two small configs are clearer.
   - The bundle id differs from the Apple TV app's (`computer.lithium.client`). They are different apps.
2. **The shell says whether it is a TV.**
   - `MainActivity` checks `UiModeManager.getCurrentModeType() == UI_MODE_TYPE_TELEVISION`. Before any page script runs, it injects `window.lithiumShell = { platform: 'android', tv }` (AndroidX WebKit `addDocumentStartJavaScript`, with `evaluateJavascript` at page start where the feature is missing).
   - `shell()` already prefers `window.lithiumShell`. Its Capacitor fallback becomes: `getPlatform()` gives the platform, and `tv: false` for iOS.
   - *Alternative:* a user-agent suffix. Rejected: the first request's user agent can't be set reliably after Capacitor starts loading.
3. **`Shell.platform` gains `'ios'`.** `deviceName()` reads the form factor:
   - iOS: "iPhone" or "iPad", from `navigator.maxTouchPoints` and screen size (or the injected shell when the native side sets `form`);
   - Android: "Android TV", "Android phone" or "Android tablet", from the shell's `tv` and `form` (a smallest width of 600 dp or more is a tablet, set by `MainActivity`).
4. **iOS networking.** `Info.plist`:
   - `NSAppTransportSecurity` / `NSAllowsLocalNetworking = true` (plain HTTP to local addresses and `.local` names);
   - `NSAllowsArbitraryLoadsInWebContent` for servers reached by a public IP over HTTP;
   - `NSLocalNetworkUsageDescription`.
   No Bonjour discovery in this change: the web UI's connect page asks for an address, as in other shells.
5. **iOS background audio.**
   - `UIBackgroundModes: audio`. At launch, `AppDelegate` sets `AVAudioSession` to `.playback`, so the web view's `<audio>` keeps playing when locked.
   - WebKit maps `navigator.mediaSession` (metadata, artwork, action handlers, position state) to Now Playing in a `WKWebView`, so `lib/mediaSession.ts` needs no iOS code.
   - *Risk:* if a device shows no lock-screen controls, a small Capacitor plugin sets `MPNowPlayingInfoCenter` and `MPRemoteCommandCenter` from the same `NowPlaying`. Task 4.3 checks this on a device first.
6. **Android background audio: a `MediaSessionPlugin` with a foreground service.**
   - The Android WebView ignores `navigator.mediaSession` (only Chrome shows its notification).
   - The plugin starts a `mediaPlayback` foreground service with a `MediaSessionCompat` and a `MediaStyle` notification. It sends the session's buttons back to the web UI as plugin events.
   - `lib/mediaSession.ts` calls it whenever it updates the browser's session: metadata, artwork URL, playing/paused, position and duration, which actions exist. It also maps the events to the same handlers.
   - The foreground service also keeps the process, and so the web view's audio, alive with the screen off.
   - *Alternative:* the `@jofr/capacitor-media-session` plugin, which does this. Rejected unless it supports Capacitor 8 at implementation time: one native file of our own costs less than a dependency that lags Capacitor's majors.
7. **Video.**
   - iOS: the web player as is. `WKWebView` uses AVPlayer underneath, which gives full screen, Picture in Picture (`allowsPictureInPictureMediaPlayback`) and AirPlay.
   - Android phones keep `NativePlayerPlugin`/`PlayerActivity`. Media3's `PlayerView` already has touch controls, and the activity allows rotation (`sensorLandscape`) on phones.
8. **Builds.**
   - `pnpm --filter ios sync` runs the web build and `cap sync ios`. `pnpm --filter ios open` opens Xcode.
   - CI builds for the simulator (`xcodebuild -sdk iphonesimulator`, no signing) in `lithium-tv-apps.yml`, as for tvOS.
   - Running on a device needs a team chosen in Xcode's Signing tab. This is documented, not scripted.

## Risks / Trade-offs

- **[iOS Now Playing in WKWebView may not show everything, such as seeking]** → Mitigation: the device check in task 4.3, with the native plugin fallback (decision 5).
- **[Android 14+ needs the `FOREGROUND_SERVICE_MEDIA_PLAYBACK` permission and a service type; Android 13+ needs `POST_NOTIFICATIONS` at runtime]** → Mitigation: declare both. Ask for notifications the first time music plays, and play without the notification when the person refuses.
- **[TV detection on a Fire TV]** → It reports `UI_MODE_TYPE_TELEVISION`, as Google TV does. Also treat `android.software.leanback` as a TV.
- **[No e2e in a real shell]** → The e2e script drives the web UI with a fake `window.lithiumShell` (iOS and Android phone) in Chrome's phone emulation: layout, device names, the media-session bridge calls. The native parts are checked on devices and listed in the tasks.

## Open Questions

- Which Apple developer team signs device builds? This is the user's choice in Xcode, and the repository needs no change for it.
