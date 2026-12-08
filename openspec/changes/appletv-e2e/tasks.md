## 1. Test

- [x] 1.1 `apps/web/tests/e2e/appletv.mjs` through Appium's WebDriver API (remote presses, focus steering, keyboard typing)
- [x] 1.2 Register it in `run.mjs` (skipped without the simulator build or Appium)
- [x] 1.3 Real-server mode: titles from the API, progress restored, API session signed out

## 2. Fixes

- [x] 2.1 No keyboard on arrival (connect, sign-in)
- [x] 2.2 Shelves and home's header as focus guides
- [x] 2.3 Progress saved on beforeRemove; title page and home wait for it; home reloads on focus
- [x] 2.4 tvOS-native text fields

## 3. Check

- [x] 3.1 Passes on the fixture and on a real server (Claudy)
