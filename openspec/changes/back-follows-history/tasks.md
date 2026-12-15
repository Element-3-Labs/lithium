## 1. Web
- [x] 1.1 `lib/back.ts`: Back to the page visited before, else Home; nothing on Home (unit: `tests/back.test.ts`)
- [x] 1.2 `main.tsx`, `BackButton`, `useTrackpadBack`, `lib/tv.ts` use it; on a TV's Home, Back goes to its top; `window.lithiumBack` for the native apps
- [x] 1.3 Remove `pageParent`, `titleParent`, `useParentPage`, the history trail and the page stack's "up" step

## 2. Apple TV
- [x] 2.1 `lib/back.ts` with `router.back()`, else Home; Menu on Home goes to its top; the Back button everywhere but Home

## 3. TV and Android apps
- [x] 3.1 Tizen and webOS shells: a short Back calls `lithiumBack`, held 0.8 s quits
- [x] 3.2 Xbox: B timed in the controller loop (held, "exit"); the system Back only when it isn't that B
- [x] 3.3 Android `MainActivity`: the TV remote's Back timed (held, `finish()`); a phone's Back on Home goes to the background

## 4. Tests and site
- [x] 4.1 e2e `tests/e2e/back-history.mjs` (was `back-goes-up.mjs`), and the scripts that use Back
- [x] 4.2 Website: the catalog's "Back retraces your steps"; platform READMEs
