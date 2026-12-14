## Why

An app opens on a blank dark screen until it has loaded the session, and the Apple TV app opens on Expo's white default. A short splash with the logo says the app is starting.

## What Changes

- Every app opens on the Lithium logo, large and centered on the charcoal ground. It fades out when the app shows, never later than 2 s, even when the server is slow.
- Web, desktop, Android, iOS, Tizen, webOS and Xbox share the web UI's splash: markup and styles in `index.html`, and `public/splash.js`, a file and not an inline script so the desktop's CSP allows it. The desktop's tray and voice windows open without it.
- Apple TV: the `expo-splash-screen` plugin with the logo on `#141518`. Expo hides it on the first frame.

## Capabilities

### New Capabilities

### Modified Capabilities
- `client-app`: a splash screen at launch.

## Impact

`apps/web`: `index.html`, `public/splash.js`, `src/router.tsx`, `tests/e2e/splash.mjs` (new), `tests/e2e/run.mjs`. `apps/appletv`: `app.json`, `assets/images/splash-logo.png`. The native launch images (Android, iOS) are unchanged.
