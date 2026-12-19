## 1. Web
- [x] 1.1 `useSaving` hook (idle → saving → saved for 2 s → idle; an error goes back to idle and rethrows). Verify: `apps/web/tests/useSaving.test.tsx`.
- [x] 1.2 `SaveButton`: labels in one grid cell (no width jump), spinner with `motion-reduce`, `aria-busy`, `aria-disabled` instead of `disabled` (keeps focus), a polite status for screen readers.
- [x] 1.3 Use it on every settings save button: `pages/settings/*`, `pages/server/[key]/settings/*` (not `quality.tsx`), `components/settings/*`; remove their success toasts.

## 2. Apple TV
- [x] 2.1 `lib/useSaving.ts` and `components/SaveButton.tsx` (stays focusable while saving, announces the state); account, languages, devices and profiles screens.

## 3. Tests
- [x] 3.1 e2e `apps/web/tests/e2e/server-settings.mjs`: Download settings save → the button reads "Saved", keeps the focus, then "Save" again.
- [x] 3.2 Scripts that waited for removed toasts wait for the "Saved" button: `download-rules.mjs`, `torrent-client.mjs`, `wanted-episodes.mjs`, `languages.mjs`, `description-language.mjs`, `subtitles.mjs`, `music-imports.mjs`.
