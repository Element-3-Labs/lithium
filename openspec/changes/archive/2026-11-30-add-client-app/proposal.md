## Why

M2: people watch on TVs and desktops, not in the admin web UI. PRD §8 asks for one app (Expo with `react-native-tvos`) for Apple TV and Android TV, whose react-native-web build also runs on desktops (inside Tauri, next change). Everything it needs already exists on the server: auth, profiles, libraries, items, continue watching, adaptive playback sessions, progress.

## What Changes

- **`apps/client`.** An Expo app (SDK 57, `react-native-tvos` 0.86) with the TV config plugin, Expo Router, and a web target. It uses `@lithium/api-client`, and a small theme matching DESIGN.md (charcoal and amber, artwork first).
- **Connect.**
  - "Where is your Lithium server?": an address (`http://…:8730`), checked with `/api/v1/health` and remembered.
  - LAN discovery and invite QR codes come later; on desktop, "On this computer" comes with the Tauri shell.
- **Sign in** with username and password, then a **profile picker** (with PIN pad) like the web UI's.
  - The token is stored in the secure store on TV and in local storage on web.
  - Sign out.
- **Home:** Continue watching, then each library as a shelf. **Library:** a poster grid. **Detail:** artwork, overview, play or resume, seasons and episodes, watched toggle.
- **Player:**
  - starts a playback session with this platform's capabilities;
  - plays it with `react-native-video` on TV, and with `<video>` plus hls.js on web;
  - resumes, reports progress every 10 s, and marks watched at the end;
  - offers audio and subtitle choice.
- **TV-first input.** Everything is reachable with the D-pad, with a visible focus ring, and Back goes up a level. Mouse and keyboard work on web.
- **Server: CORS for apps.** The API allows any origin for bearer-token requests, without credentials (cookies are never sent cross-origin), so the desktop app (`tauri://localhost`) and the web build can call it.

Non-goals:
- remote access over iroh from the app (it needs a native iroh module; LAN and reachable addresses first);
- music UI;
- search;
- subtitle search;
- phone layouts;
- store builds.

## Capabilities

### New Capabilities
- `client-app`: the TV and desktop app (connect, sign in, profiles, home, browse, detail, player).

### Modified Capabilities
- `server-api`: cross-origin requests from apps are allowed for bearer-token calls.

## Impact

- New `apps/client` (Expo). Root scripts: `dev:client`, `build:client:web`.
- Server: `tower-http` CORS layer on `/api/v1` (no credentials).
- CI: client typecheck and tests.
