# Tasks

## 1. Apps report the palette

- [x] 1.1 Share the palette's context and action runner between the palette and an always-mounted reporter (`CommandPalette.tsx`).
- [x] 1.2 A store of the fixed rows (`lib/commandPalette.ts`), without sign out, feedback and remote; `openActions()` includes them.
- [x] 1.3 Vitest: the reported rows include Go to and actions, not sign out.

## 2. Server

- [x] 2.1 `Scope::Manage` and its allowed writes (`auth.rs`), with unit tests; a migration widening `sessions.scope`.
- [x] 2.2 `queue` command: `next` and `append` with refs, validated like `play`.
- [x] 2.3 Integration test: a Manage token pauses a download and accepts a request, and gets 403 on settings.
- [x] 2.4 OpenAPI regenerated.

## 3. The catalog (`packages/core/src/commands`)

- [x] 3.1 Types: commands, the context (servers, the app, open).
- [x] 3.2 Playback: the player, the queue, moving playback.
- [x] 3.3 Titles: search, play, play next, add to queue, open, mark watched; continue watching, recently added; request, add to wanted.
- [x] 3.4 Server: downloads, requests, jobs, stats, libraries, wanted.
- [x] 3.5 Vitest for each with a fake context.

## 4. The palette

- [x] 4.1 A drill-in stack: open, Back, questions, confirmations, live lists, details.
- [x] 4.2 The app's context: its servers, the local player (with the queue additions), navigation.
- [x] 4.3 The catalog in the Actions and Find palettes; the screen's own extras kept.
- [x] 4.4 Manage among the token levels in Settings → Agents & API.

## 5. Raycast

- [x] 5.1 `apps/raycast`: manifest and picking the app (playing, else this Mac's desktop app, else the first; a chosen one kept), unit-tested.
- [x] 5.2 Servers: add, edit, remove, each with a token.
- [x] 5.3 The catalog as Raycast lists (push, forms, confirmations, refresh).
- [x] 5.4 Commands: Control Lithium, Search, Downloads, Requests, Jobs, Server Stats, Play/Pause, Next, Previous, Ask Lithium.
- [x] 5.5 Menu bars: Now Playing, Activity.

## 6. Docs and checks

- [x] 6.1 Docs: `raycast.md`, the token levels, `mcp.md` (the queue additions).
- [x] 6.2 Pre-commit checks; `ray build` and lint.
- [ ] 6.3 E2E: `palette-catalog.mjs` (stats, jobs, scan, confirm) and `palette.mjs` pass; still to do with real data: downloads, refusing with a reason (needs a TMDB key), adding to the queue (needs music). `agents.mjs` fails only at its older "Stop" step.
- [ ] 6.4 By hand on Claudy with tokens the user makes: Raycast's lists and menu bars, moving playback.
