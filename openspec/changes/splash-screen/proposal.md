## Why

An app opens on a blank dark screen until it has loaded the session, and the Apple TV app opens on Expo's white default. A short splash with the logo says the app is starting.

## What Changes

- Every app opens on the animated Lithium logo (`splash.mp4`: muted, 250 px, its background blended to the charcoal ground), centered. It fades out when the app shows, never later than 2 s, even when the server is slow.
- Web, desktop, Android, iOS, Tizen, webOS and Xbox share the web UI's splash: markup and styles in `index.html`, and `public/splash.js`, a file and not an inline script so the desktop's CSP allows it. The desktop's tray and voice windows open without it.
- Apple TV: the `expo-splash-screen` plugin shows the video's first frame, then the same video plays over the app (`react-native-video`) until the saved servers are read, 2 s at most.

## Capabilities

### New Capabilities

### Modified Capabilities
- `client-app`: a splash screen at launch.

## Impact

`apps/web`: `index.html`, `public/splash.js`, `src/router.tsx`, `tests/e2e/splash.mjs` (new), `tests/e2e/run.mjs`. `apps/web/public/splash.mp4`. `apps/appletv`: `app.json`, `assets/images/splash-logo.png`, `assets/splash.mp4`, `src/app/_layout.tsx`. The native launch images (Android, iOS) are unchanged.
