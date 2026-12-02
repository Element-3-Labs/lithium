# Tasks

## 1. Server
- [x] 1.1 `GET /search/everything` (items of every kind with a `context` line, and people seen in visible titles). Verify with integration tests in `tests/it/search.rs`:
  - a track with its artist and album, and an episode with its show and code, are found;
  - a kid doesn't get a rated title, its children, or people seen only in it;
  - a friend sees only shared libraries.

  Then `pnpm generate:api`.

## 2. Palette core
- [x] 2.1 `lib/commandPalette.ts`: `run` and `shortcut` on items, the `paletteCommands` store and `usePaletteCommands`, `parseVerb`, `libraryViews`, and switch-server items. In `ItemMenu`, split `itemActions` from `useItemActions` and add Download. Verify with unit tests for `parseVerb`, `libraryViews`, registration and removal.
- [x] 2.2 `CommandPalette`: registered groups first; the deeper result groups (from `/search/everything`); actions on a result (→, Tab, ←, Esc); verb rows; request rows with `RequestDialog`; switch profile; `kbd` hints; opening over the player. Verify with `pnpm typecheck` and the e2e in 4.1.

## 3. Commands where they live
- [x] 3.1 Title page commands (play, shuffle, resume, next episode, queue, playlists, watched, cast through `castPickerOpen`, download, admin tools), and `profiles.tsx` `?pick=`. Verify with `pnpm typecheck`.
- [x] 3.2 `QueuePlayer` music commands and "Go to …". `MediaPlayer` commands (audio, subtitles, quality, skip, next episode, play on, full screen, stream info) with shortcut hints. Verify with `pnpm typecheck`.

## 4. Checks
- [x] 4.1 Extend e2e `palette.mjs` (Chrome and WebKit):
  - "Shuffle <album>" on an album page plays;
  - "play <album>" from Home plays;
  - → on a result shows "Add to queue";
  - "Next track" moves on;
  - "Subtitles: Off" in the video player, with focus back;
  - "Unwatched Movies" opens the filtered view;
  - an episode is found by name.

  Then the full pre-commit checks and `/impeccable audit`. Verify that all pass.
