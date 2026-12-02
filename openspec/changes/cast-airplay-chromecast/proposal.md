# Proposal

## Why
`cast-lithium` lets a person send a title to any screen running Lithium. Many homes also have an Apple TV or Mac with AirPlay, or a Chromecast or Google TV, with no Lithium app on it. Each sending app should offer these devices through its platform's own casting, in the same "Play on…" picker and with the same remote bar. This is the second of three casting changes (then DLNA TVs). It serves the client-app and LAN goals (PRD §8, G9).

## What Changes
- **AirPlay** where WebKit has it: Safari on macOS, iOS and iPadOS, and the macOS desktop app's web view.
  - "Play on…" gains an **AirPlay** entry that opens Apple's device picker for the player's video.
  - The Apple device fetches the stream itself, from the server's **LAN address**.
- **Chromecast (Google Cast)**:
  - **Chrome on a computer:** a **Chromecast** entry opens Google's device picker. Google's Web Sender SDK is loaded only then. The title plays in Google's Default Media Receiver, so there's no receiver app to publish.
  - **Chrome on Android:** the Remote Playback API, from the same entry.
  - **The Android app** (whose web view has no Cast): a small native Cast plugin, behind the same entry.
- **One remote:** while AirPlay or a Chromecast plays, the existing remote bar drives it: position, play/pause, seek, audio and subtitles where the device allows, volume, and Stop. Progress is saved for the person casting, as for Lithium screens.
- **The server's LAN address:** a new `GET /api/v1/cast/lan` returns the address devices on the network reach the server at. AirPlay and Chromecast are offered only when there is one.
- **Playback for a device:** a playback session can be asked for a Chromecast's or Apple device's capabilities, with absolute LAN URLs for the stream and subtitles.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `casting` (from `cast-lithium`): adds AirPlay and Chromecast targets to "Play on…", and the remote for them.

## Non-goals
- A Lithium receiver app for Chromecast (the Default Media Receiver is enough), and server-side AirPlay or Cast. The user chose each app's native casting.
- Chromecast from Safari or Firefox, and AirPlay from Chrome: those browsers don't offer it.
- Casting from the TV apps (Apple TV, Android TV, Samsung, LG, Xbox).
- Casting while away from home (remote access): the device must reach the server on the LAN.
- Roku, Miracast and screen mirroring.
- DLNA TVs (the next change, `cast-dlna`).

## Impact
- **Server:**
  - `api/cast.rs`: `GET /cast/lan`, the server's LAN base URL.
  - `api/stream.rs`: absolute stream and subtitle URLs for sessions opened for a device.
  - New capability profiles in `packages/core`: Chromecast and AirPlay.
- **Web:**
  - `lib/cast.ts`: the target kinds and a driver per protocol (Lithium screen, AirPlay, Google Cast, Remote Playback);
  - `CastButton` (the new entries) and `CastBar` (driven by the active driver);
  - the Google Cast SDK, loaded on demand in Chrome only.
- **Android app:** a `CastPlugin` (Google Cast SDK, `play-services-cast-framework`) in `apps/android`, used by `lib/cast.ts` in the app.
- **Desktop app:** AirPlay allowed in the macOS web view, if Tauri's WKWebView exposes it (checked by the first task).
- **Tests:** unit tests for which targets each platform offers and for each driver's state mapping, and a server test for `/cast/lan`. Manual checks on an Apple TV or Mac, a Chromecast and the Android app, since no headless browser can cast.
