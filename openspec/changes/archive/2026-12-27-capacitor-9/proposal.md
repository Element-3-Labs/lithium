# Proposal

## Why

The Android and iPhone apps run on Capacitor 8. Capacitor 9 is current, and its CLI clears the 23 remaining `pnpm audit` warnings (tar). Moving to it also brings the apps onto the current platform SDKs: Android 17 (API 37) and Xcode 27. On Android 17, an app that targets API 37 can't reach the local network without the new `ACCESS_LOCAL_NETWORK` permission, and Lithium reaches the local network all the time (a server at home, nearby devices). So the upgrade has to ask for that permission, at the right moment and with a clear reason (PRD G12 and §8's platform table: the Android TV, Fire TV and phone apps share the one web UI).

## What Changes

- Both Capacitor apps move to Capacitor 9.2 with `@capacitor/app` 9. They bundle the same web UI and its `@capacitor/core`, so they move together.
- **BREAKING** Android: the minimum is Android 8.0 (API 26, from 7.0). Fire TV Sticks still on Fire OS 6 (Android 7.1) keep the last release that supports them. The app targets API 37, with Gradle 9.8, AGP 9.4 and edge-to-edge drawing.
- Android 17: the app declares `ACCESS_LOCAL_NETWORK` and asks for it the first time it needs the local network: before nearby discovery starts, or before it first reaches a server at a local address. A short in-app explanation (usable with a D-pad) comes before the system dialog. If the person refuses, local servers and nearby devices say why and offer to ask again (or to open the app's settings, once Android stops showing the dialog). Remote servers keep working. Below Android 17 nothing changes.
- Nearby discovery on Android no longer starts as the app opens. It starts once the app may use the local network.
- **BREAKING** iPhone: the minimum is iOS 16 (from 15), built with Xcode 27. The app gets Capacitor 9's SwiftUI entry point.
- CI builds the iPhone and Apple TV apps on the `xcode-27` runner.
- The website's downloads page gives the Android, Fire TV and iPhone minimums.

## Capabilities

### New Capabilities
- `local-network-permission`: when and how the Android app asks to use the local network, and what it shows when it may not.

### Modified Capabilities
- `nearby-devices`: on Android 17, announcing and finding devices and servers waits until the app may use the local network.

## Non-goals

- Using the system's service picker (`NsdManager` with `FLAG_SHOW_PICKER`) instead of the permission. It wouldn't cover servers added by address, or the app announcing itself.
- Detecting names that resolve to a local address (a DNS name pointing at a home server). The unreachable-server screen offers the permission instead.
- Moving the Apple TV app (Expo, not Capacitor), or the desktop apps (Tauri).
- An "Advanced" toggle or a setting to turn the prompt off.

## Impact

- `apps/android`: Gradle files, `variables.gradle`, `gradle.properties`, the manifest, `MainActivity`, `NearbyPlugin`, and a new `LocalNetworkPlugin`.
- `apps/ios`: the Xcode project (iOS 16 minimum, SwiftUI entry, no `Main.storyboard`), `CapApp-SPM`, `AppDelegate` and `SceneDelegate`.
- `apps/web`: `@capacitor/core` 9, a new `lib/localNetwork.ts` with its explanation dialog, `lib/nearby.ts`, the connect page, and the server-unreachable screen.
- `.github/workflows/lithium-tv-apps.yml` and `lithium-release.yml`: the `xcode-27` runner.
- `apps/site`: the downloads notes and the apps feature page.
- `pnpm audit`: the Capacitor CLI's tar advisories go away.
