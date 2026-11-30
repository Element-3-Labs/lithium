# Proposal

## Why

Lithium has two UIs for the same product:
- **The Nuxt/Vue web UI** (`apps/server-ui`): admin, browse and play, TV navigation.
- **The Expo/React Native app** (`apps/client`): TV, and desktop through react-native-web in Tauri.

Every viewing feature is built twice, and neither UI reaches Android TV, Fire TV, Samsung, LG or Xbox. The product owner wants:
- **One web technology as the base** for the server UI, the browser client and every TV platform that can run web code.
- **The Apple TV app** (which can't run web code) to be as close to the web UI as possible (PRD G10, G12, §8).

## What Changes

- **New web app.** `apps/web` is a React + TypeScript single-page app (Vite, Tailwind v4, shadcn/ui, React Router). It replaces the Nuxt UI page for page: admin, setup, browse, play, people, wanted, calendar, downloads and settings, with the same behaviour, design and TV navigation.
  - **Connect screen.** Outside a server (in an app shell), it first asks for the server's address, as the TV app does today.
- **New shared package.** `packages/core` holds the pure TypeScript logic shared by the web app and the Apple TV app: API client setup, playback capabilities, formatting, invites, wanted helpers, server address handling.
- **Server.** It serves the `apps/web` build as its web UI.
- **Desktop app.** It loads the same web build. The server UI is now part of the app, so the separate server-UI window goes away.
- **Android TV / Google TV / Fire TV.** New `apps/android` (Capacitor) wraps the web build in one APK with a TV launcher entry. Playback goes through a native ExoPlayer view, because the Android web view can't play everything the device can (HEVC/HDR, Dolby/DTS).
- **Samsung (Tizen) and LG (webOS).** New `apps/tizen` and `apps/webos` package the web build as native TV web apps.
- **Xbox.** New `apps/xbox`: a UWP host app with WebView2 that loads the web build.
- **Apple TV.** `apps/client` becomes `apps/appletv`: the React Native tvOS app, using `packages/core`. It mirrors the web TV mode's screens, names and design tokens; its web and desktop targets are removed.
- **BREAKING (developers).** `apps/server-ui` is removed once `apps/web` reaches parity. `pnpm dev:ui` and `build:ui` now target `apps/web`.

## Non-goals

- **Roku and PlayStation:** no web runtime (Roku needs BrightScript; PlayStation is partner-only).
- **No new product features.** Behaviour stays as specified, except connecting to a chosen server from app shells.
- **No store publishing.** Signing and store submissions are later work.

## Capabilities

### New Capabilities
- `tv-apps`: the platform apps around the web UI (Android TV/Fire TV, Tizen, webOS, Xbox) and the Apple TV app's relation to it.

### Modified Capabilities
- `web-ui`: "Served by the server" (also runs inside app shells, connected to a chosen server).
- `desktop-app`: "Desktop app" and "Server on this computer" (run the web UI; setup opens in the app, not in a second window).

## Impact

- **New:** `apps/web`, `packages/core`, `apps/android`, `apps/tizen`, `apps/webos`, `apps/xbox`.
- **Renamed:** `apps/client` → `apps/appletv`.
- **Removed:** `apps/server-ui`.
- **Changed:**
  - `apps/desktop` (`frontendDist`, resources, commands);
  - `crates/lithium-server` (default UI directory name in docs and config examples only);
  - root `package.json` scripts, `AGENTS.md`, `README`s.
- **In-flight changes:**
  - `add-desktop-mpv-player`: its client-side tasks move from `apps/client/src/player` to `apps/web`.
  - `seekable-hls`: its client tasks target `apps/web` and `apps/appletv`.
- **Tooling:** the Android build uses the local Android SDK. Tizen, webOS and Xbox builds need their SDKs (Tizen Studio, ares-cli, Windows/Visual Studio) and are not built on macOS CI.
