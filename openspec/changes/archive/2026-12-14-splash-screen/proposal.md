## Why

An app opens on a blank dark screen until it has loaded the session, and the Apple TV app opens on Expo's white default. A short animated splash says the app is starting.

## What Changes

- Every app opens on the animated Lithium logo, muted, 250 px (dp, pt) and centered on the charcoal ground: its first frame, then after 1 s it plays, and at its end the splash fades out quickly (150 ms), or once the app is ready if that comes later. 8 s at most, should the video not play. Under reduced motion it stays on the first frame and goes as soon as the app is ready.
- Web, desktop, Android, iOS, Tizen, webOS and Xbox share the web UI's splash: markup and styles in `index.html`, and `public/splash.js`, a file and not an inline script so the desktop's CSP allows it. The video is on pure black with `mix-blend-mode: screen`, so it melts into the ground whatever the colour management. The desktop's tray and voice windows open without it.
- Apple TV: the same video plays over the app (`react-native-video`), the ground blended into it (no blend modes in React Native).
- Each native launch screen shows the video's first frame at the same size, so it hands over to the video without a jump: Android (before 12 and its system splash from 12), iOS, Apple TV (`expo-splash-screen`), Xbox, webOS (`splashBackground`).
- `scripts/splash.sh` generates all of it from `assets/lithium-logo-animated.mp4`.

## Capabilities

### New Capabilities

### Modified Capabilities
- `client-app`: a splash screen at launch.

## Impact

`apps/web`: `index.html`, `public/splash.{js,mp4,jpg}`, `src/router.tsx`, `tests/e2e/splash.mjs` (new), `tests/e2e/run.mjs`. `apps/appletv`: `app.json`, `assets/splash.mp4`, `assets/images/splash-logo.png`, `src/app/_layout.tsx`. `apps/android` (`res/drawable/splash*.xml`, `drawable-nodpi/splash_logo.png`, `values/splash.xml`, `styles.xml`; the old `splash.png` set removed), `apps/ios` (`Splash.imageset`, `LaunchScreen.storyboard`), `apps/xbox` (`SplashScreen.png`), `apps/webos` (`splash.png`, `appinfo.json`, `build.sh`). `scripts/splash.sh` (new), `scripts/icons.sh` (no longer makes splashes).
