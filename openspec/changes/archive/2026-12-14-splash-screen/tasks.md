## 1. Splash

- [x] 1.1 Web splash in `index.html` + `public/splash.js` (not in the tray or voice window)
- [x] 1.2 `Root` tells it once the session has loaded (or failed): `__appReady`
- [x] 1.3 The animated logo, muted, 250 px: first frame, 1 s, plays, quick fade at its end (or when the app is ready, if later), 8 s at most; still under reduced motion
- [x] 1.4 Web: on black, `mix-blend-mode: screen`; Apple TV: the ground blended into its copy
- [x] 1.5 Native launch screens show the first frame at 250: Android (< 12 and 12+), iOS, Apple TV, Xbox, webOS
- [x] 1.6 `scripts/splash.sh` generates every splash from `assets/lithium-logo-animated.mp4`
- [x] 1.7 e2e: `tests/e2e/splash.mjs` (first frame for 1 s, plays muted, 250 px, centered, screened; stays to the video's end; stays until a late app is ready; goes when the app is ready if the video fails; reduced motion; none in the tray window)
