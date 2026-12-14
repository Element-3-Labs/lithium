## 1. Splash

- [x] 1.1 Web splash in `index.html` + `public/splash.js` (2 s cap, fade, reduced motion, not in the tray or voice window)
- [x] 1.2 `Root` hides it once the session has loaded (or failed)
- [x] 1.3 Apple TV: `expo-splash-screen` plugin, logo on `#141518`
- [x] 1.5 The animated logo (muted, 250 px, background matched) on the web and Apple TV; reduced motion shows its first frame
- [x] 1.4 e2e: `tests/e2e/splash.mjs` (logo large and centered, gone by 2 s with a slow server, gone as soon as the app shows, none in the tray window)
