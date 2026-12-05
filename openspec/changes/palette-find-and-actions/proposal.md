## Why
One palette mixed finding things (titles, artists, pages) with doing things (Pause, Sign out). Finding a title meant scrolling past actions, and actions were hard to see at a glance.

## What Changes
- **Cmd/Ctrl+P** finds: recent titles, titles, albums and tracks, episodes, people, pages, requests, search. No actions on its first level; → on a title still lists its actions, and a typed verb ("play muse") still gives ready commands, so voice keeps working.
- **Cmd/Ctrl+Shift+P** lists actions: those of what's open (the player, the title page, the music) first, then those from anywhere (advanced settings, scan, switch server or profile, feedback, sign out).
- A palette's own shortcut closes it; the other's switches to it.

## Impact
- `apps/web/src/lib/commandPalette.ts`, `apps/web/src/components/CommandPalette.tsx`, `apps/web/tests/e2e/palette.mjs`.
