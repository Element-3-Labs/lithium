# Tasks

## 1. Logic
- [ ] 1.1 `lib/commandPalette.ts`:
  - the open store;
  - `fuzzyScore`;
  - `places(context)` and `actions(context)` by role;
  - recent titles (`rememberTitle` and `recentTitles`, safe storage).

  Verify with unit tests in `apps/web/tests/commandPalette.test.ts`:
  - the fuzzy order, accents and no-match;
  - admin pages and "Scan all libraries" only for admins;
  - Requests only when allowed;
  - recent titles are capped at 5, newest first, without duplicates;
  - throwing or corrupt storage reads as empty.

## 2. Palette
- [ ] 2.1 `components/CommandPalette.tsx` (dialog, combobox and listbox, grouped rows, keyboard with wrapping, debounced and merged title search, the "Search for" row, a live count), plus the Cmd/Ctrl+P listener mounted in `layouts/Default.tsx` (not in TV mode or over the player). Verify with `pnpm typecheck` and by hand with the keyboard.
- [ ] 2.2 The "Search or jump to… ⌘P" entry in `AppNav`, and `rememberTitle` on the title page. Verify with `pnpm typecheck`, and by hand that the entry opens the palette and a visited title shows under Recent.

## 3. Checks
- [ ] 3.1 e2e `apps/web/tests/e2e/palette.mjs`, in Chrome and WebKit:
  - Cmd+P opens it from a text field, and Esc returns focus;
  - typing a movie's name and Enter opens it;
  - a place opens by a few letters;
  - arrows wrap;
  - "Search for" opens the Search page with the text;
  - Recent lists a visited title;
  - no palette in TV mode.

  Then `pnpm typecheck && pnpm test`, and `/impeccable audit` on the palette. Verify that all pass.
