# Proposal

## Why

Lithium has apps for TVs and desktops, but none for phones and tablets: on an iPhone or an Android phone, people use the web UI in a browser, where music stops when the screen locks and casting is limited. PRD §8.1 plans phone apps as "the web UI's phone layout in a Capacitor shell" (low cost). The web UI already has that layout (bottom tab bar, full-screen music player), and the Android app is already Capacitor.

## What Changes

- **iOS app (new, `apps/ios`):** a Capacitor shell around the web UI build, for iPhone and iPad, in the web UI's phone (or tablet) layout.
  - Connects to servers at home over plain HTTP (App Transport Security allows local networking), and signs in with a device token like the other app shells.
  - Music keeps playing with the screen locked or the app in the background, with its title, artwork and controls on the lock screen and in Control Center.
  - Video plays in the web player, which on iOS is AVPlayer: full screen, Picture in Picture and AirPlay.
  - It builds from Xcode onto a real device (a developer team set in Xcode); CI builds it for the simulator.
- **Android app on phones and tablets:** the existing app (`apps/android`, one APK) starts in TV mode only on a TV. On a phone or tablet it uses the phone layout, with touch.
  - It keeps its native video player (ExoPlayer) and Chromecast on both.
  - Music keeps playing in the background, with a media notification and lock-screen controls.
  - It names itself "Android phone" or "Android tablet" in the person's devices, not "Android TV".
- **Web UI:** knows the iOS shell (`platform: 'ios'`). It takes a shell's TV flag from the shell itself, not from the platform name. Device names cover phones and tablets.
- Out of scope, as PRD §8.1 says: Live Activities (Dynamic Island), and publishing to the App Store or Google Play.

## Non-goals

- No App Store or Play Store listing, signing for distribution, or TestFlight in this change: it builds and runs on a developer's device.
- No Live Activities, widgets, CarPlay or Android Auto.
- No offline downloads on phones (the desktop app's offline copies stay desktop-only).
- No native music player: music keeps playing through the web UI's audio, kept alive and mirrored to the system's controls.
- No changes to the Apple TV app.

## Capabilities

### New Capabilities
- `phone-apps`: the iOS and Android apps on phones and tablets. Covers the shells, the phone layout, the server connection and sign-in, background music with system controls, video playback, casting and device names.

### Modified Capabilities
- `tv-apps`: "TV mode in app shells" now applies only when the shell runs on a TV. The Android shell decides at launch whether the device is a TV.

## Impact

- New `apps/ios` (Capacitor 8 iOS project: `@capacitor/ios`, Xcode project, Info.plist keys for local networking and background audio).
- `apps/android`:
  - `MainActivity` tells the web UI whether the device is a TV (the UI mode), before the page's scripts run.
  - A media-session foreground service mirrors what plays.
  - The manifest gets the foreground-service and notification permissions.
- `apps/web`: `lib/connection.ts` (the `Shell` type, `shell()`, `deviceName()`), `lib/mediaSession.ts` (the Android bridge), and the new e2e script `phone-apps.mjs`.
- CI: `.github/workflows/lithium-tv-apps.yml` builds the iOS app for the simulator next to the Android APK. `lithium-ci` path filters add `apps/ios/**`.
- Docs: `apps/ios/README.md`, `apps/android/README.md`, and the website's apps page.
