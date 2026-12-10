# Tasks

Parked for later. A first version of the code is in `implementation.patch`; restore it with `git apply openspec/changes/appletv-search/implementation.patch`. That version passed `pnpm --filter appletv typecheck` and `test`, but never ran on a device.

## 1. Code (in the patch)

- [ ] 1.1 `src/lib/search.ts`: sorts hits into rows by kind, with a vitest test.
- [ ] 1.2 `src/app/search.tsx`:
  - a field focused on arrival;
  - a search that waits for typing to pause (300 ms), where only the latest answer counts;
  - rows of posters;
  - the "Nothing found" message.
- [x] 1.3 `_layout.tsx`: holding Play/Pause opens Search, only when signed in, and not on the player or on Search. No "Search (hold ⏯)" button on Home: the web's TV mode has none (Search is in the sidebar's Explore row). Checked by `apps/web/tests/e2e/appletv.mjs`.
- [ ] 1.4 Item page: Albums and Tracks headings; an artist's albums shown as posters.

## 2. Checks

- [ ] 2.1 tvOS simulator:
  - First run `pnpm --filter appletv prebuild`, then `tvos`. Install a tvOS simulator if none is listed.
  - Test holding Play/Pause in a **release** build. In a debug build, `RCTTVRemoteHandler` also opens React Native's developer menu.
  - Typing finds a title, and an album opens to its tracks.
- [ ] 2.2 By hand on a real Apple TV: hold Siri in Search and dictate.
  - Risk: when results arrive, the first poster takes the selection (`autoFocus` on the first row). If that closes the keyboard during dictation, drop it.
- [ ] 2.3 Docs: a line on searching by voice, once the TV apps have a docs page (the site lists them as "coming").
