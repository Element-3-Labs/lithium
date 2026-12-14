## Why
On a phone, a title's buttons wrapped into a ragged block: Resume, then "Keep offline" (or its progress),
"Play on…" and a lone "⋯". People want only the key actions, each on its own line across the width,
and everything else in the menu.

## What Changes
- Phones (narrower than 48rem): the title header's buttons stack, each across the width: the play
  buttons (Play or Resume; an album's or artist's Play and Shuffle; a stream's choice), then "More".
- "More" is the "⋯" menu with its name beside it. It now also holds "Keep offline" (once kept: its
  progress, "Change offline languages…" and "Remove from this device") and "Play on…".
- Wider windows are unchanged.

## Impact
- Web: `components/title/TitleHeader.tsx`, `pages/title/[ref].tsx`, `components/OfflineToggle.tsx`
  (`useOfflineToggle`: the button, its menu items and its dialogs), `components/CastButton.tsx`
  (`buttonless`: the picker alone), `components/ItemMenu.tsx` (a named button; items that state).
- e2e: `tests/e2e/title-actions.mjs`.
