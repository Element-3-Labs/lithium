## 1. Focus logic

- [x] 1.1 `arrivalTarget` uses the innermost `[data-arrival]`; `focusFirstMedia` treats focus on Back (`[data-back]`) as nothing focused
- [x] 1.2 `BackButton` carries `data-back`; `moveFocus` with nothing focused skips it and prefers `<main>`
- [x] 1.3 Title and not-here pages focus their heading only without keys or TV mode

## 2. Starting points

- [x] 2.1 Album Play/Shuffle and playlist Play/Shuffle marked `data-arrival` (playlist's track list no longer)
- [x] 2.2 Not-here page's main button and `/server`'s list marked

## 3. Tests

- [x] 3.1 Unit: `tests/focusFirstMedia.test.ts` (innermost mark, Back start), `tests/spatialNav.test.ts` (first arrow skips Back)
- [x] 3.2 e2e: `apps/web/tests/e2e/keyboard-focus.mjs` covers movie, show, album, artist, playlist, a settings page and pressing Back
