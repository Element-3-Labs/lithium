## 1. Shares from the folder step

- [x] 1.1 Move the shares list and form to `components/NetworkShares.tsx`; the settings page wraps it. A share's form stops its submit from reaching a form behind the dialog.
- [x] 1.2 `LibraryFields`: a Network shares button and dialog above the picker; the picker reloads its shares when the dialog closes.
  - Verify: typecheck, vitest, a render of setup's folder step and the dialog on a test server (saving a share doesn't submit the library).

## 2. Several libraries in setup

- [x] 2.1 `pages/setup.tsx`: "Add, then another" and "Add and continue"; the libraries added listed above a fresh form.
  - Verify: `first-launch.mjs` adds one with "Add, then another", sees it listed, and continues (passes in Chrome).

## 3. Folders that can't be added

- [x] 3.1 `GET /filesystem`: `unavailable` per folder, from access(2) (Unix; Windows offered as is, marked `shortcut:`). Test with a 000 folder.
- [x] 3.2 `FolderPicker`: such a folder is greyed out, not openable or choosable, with an info button and its tooltip.
  - Verify: libraries tests, clippy, and a render on a test server with a locked folder (Choose disabled, the tooltip on focus).

## 4. Folders media doesn't belong in

- [x] 4.1 `GET /filesystem`: `warning` per folder and for the listing, from a per-OS list plus the root and the data folder. Unit test.
- [x] 4.2 `FolderPicker` passes a chosen folder's warning; `LibraryFields` shows it above the picker while the folder stays chosen. The picker shows the same message above itself while browsing inside such a folder (not at the disk's root). No sign, no confirmation.
  - Verify: typecheck, vitest, a render after choosing `/Library` (the message, no icon, no dialog).

## 5. Every information service in setup

- [x] 5.1 `pages/setup.tsx` services step: TMDB, OMDb, TheTVDB (key and PIN) and OpenSubtitles, tagged Recommended or Optional; one save sends the keys typed (metadata and subtitles settings). `first-launch.mjs` and `smoke.mjs` wait for the new heading.
  - Verify: `first-launch.mjs` passes in Chrome; a render; saving only an OMDb key, or only an OpenSubtitles key, sets it alone.

## 6. Other apps in setup, optional

- [x] 6.1 `connections.tsx` exports `Connections` (the page wraps it); setup's last step shows it in one column, tagged Optional, with "Skip for now" until an app is connected. `first-launch.mjs` and `smoke.mjs` skip it.
  - Verify: `first-launch.mjs` passes in Chrome, with a screenshot of the step.

## 7. Confetti

- [x] 7.1 `components/Confetti.tsx`: a canvas burst in three waves, colours read from the theme, `aria-hidden`, no pointer events, none with reduced motion; on setup's last page.
  - Verify: frames at 0.8 s and 2.5 s, and the canvas clear after.
