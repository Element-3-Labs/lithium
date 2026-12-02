# Design

## Context
See proposal.md for why. What exists (`apps/web/src`):

- **Search:**
  - `pages/search.tsx` queries `GET /api/v1/search?q=&limit=&offset=` on every signed-in server (`useServers`, `api(server)`).
  - It turns the results into `Source`s, merges copies with `mergeTitles`, and links them with `titleRef` (`lib/titles.ts`).
  - The endpoint returns top-level titles the person can see, best matches first.
- **Navigation:** `components/AppNav.tsx` holds the places (Home, Search, Discover, Calendar, Requests via `canRequest`, the libraries via `useLibraries` and `libraryRef`, Servers for admins via `useAdministered`, Settings, Profiles). `lib/playlists.ts` keeps each server's playlists (`playlists` store, `playlistPath`).
- **Admin pages:** `pages/server/[key]/…` (`index` Overview, `libraries`, `users`, `settings/server`, `settings/downloads`, `settings/indexers`, …). Each library scans through `POST /libraries/{id}/scan`.
- **State and sessions:** `lib/store.ts` `createStore`; `lib/session.ts` (`useSession`, `useAdvanced`, `signOut`); `lib/queue.ts` (`queue` store). `QueuePlayer` exposes play/pause through a `toggleRef`.
- **UI:** `components/ui/dialog.tsx` (Radix), `Input`, `ServerImg`, and the tokens in `styles.css`. `isTv()` (`lib/tv.ts`) tells TV mode.

## Goals / Non-Goals
**Goals:**
- One shortcut, one box, results in plain groups, everything reachable with the keyboard.
- No new dependency, and no server change.

**Non-Goals:** see proposal.md.

## Decisions
1. **State:** `paletteOpen = createStore(false)` in `lib/commandPalette.ts`. The shortcut, the nav entry and the palette share it.
2. **The shortcut** is a `keydown` listener on `window` in the capture phase, mounted by `CommandPalette` in `layouts/Default.tsx`:
   - The key is `p` or `P`, with `metaKey` on macOS (`navigator.platform` / `userAgentData`) or `ctrlKey` elsewhere, and no Shift or Alt (Cmd+Shift+P stays free).
   - It calls `preventDefault()` and toggles the palette.
   - It is ignored when `isTv()`, or when a full-screen player is open (`document.querySelector('[role=dialog][aria-label^="Playing "]')`). The player has that label already.
3. **Items:** one list of `PaletteItem = { id, group: 'Recent' | 'Titles' | 'Go to' | 'Actions' | 'Search', label, hint?, icon?, poster?, server?, run() }`.
   - **`places(context)`** and **`actions(context)`** are pure functions of `{ signedIn, libraries, playlists, administered, canRequest, advanced, hasProfiles, queued }`. They return items whose `run` navigates or acts. Being pure, they are tested by role.
   - **Recent:** `recentTitles` in `localStorage` (`lithium-recent-titles`), holding up to 5 `{ ref, title, kind, year, poster, server }`, newest first and without duplicates. Reads and writes are in `try`/`catch`, and a bad value reads as empty. The title page calls `rememberTitle(...)` once its item loads.
   - **Titles:**
     - A query, 150 ms after the last keystroke, asks each signed-in server for `limit: 8`; a run counter keeps only the latest answer.
     - Results are merged with `mergeTitles` and opened with `navigate('/title/' + titleRef(...))`.
     - Servers that fail are skipped.
4. **Matching:** `fuzzyScore(query, text): number | null`.
   - The query's letters must appear in order, ignoring case and accents (`normalize('NFD')`), and spaces in the query match anywhere.
   - Each letter scores more at a word start or right after the previous match, and less after a gap.
   - It is used for places and actions. Titles keep the server's order.
   - Groups keep their best 5, and the order of groups is Titles, Go to, Actions, then the "Search for" row.
5. **The component (`components/CommandPalette.tsx`):**
   - A Radix `Dialog`, placed toward the top of the screen and about 640 px wide, holding an `Input` with `role="combobox"`, `aria-expanded`, `aria-controls` and `aria-activedescendant`.
   - Below it, a `ul role="listbox"` with groups as `role="group"` and `aria-labelledby` set to their visible heading, and rows as `li role="option"` with `aria-selected`.
   - The selection is an index over the flat list. Up and Down wrap, Enter runs the row, Home and End jump, and a hover moves the selection.
   - The selected row is scrolled in with `scrollIntoView({ block: 'nearest' })`.
   - A polite live region says "N results".
   - Closing gives focus back (Radix does by default).
   - The rows show: posters (`ServerImg`, 40 px), a lucide icon for places and actions, the label, and a muted hint on the right (kind and year, server name when several are signed in, or a section such as "Admin · Den").
6. **The nav entry** (`AppNav.tsx`) is a button styled like the nav items, "Search or jump to…" with a `kbd` hint (`⌘P` on a Mac, `Ctrl P` elsewhere). It sits above Home and is hidden in TV mode.

## Risks / Trade-offs
- **Taking over Cmd/Ctrl+P:** printing a Lithium page isn't useful, and the browser's menu still prints. Accepted.
- **Safari and WebKit** deliver Cmd+P to pages when the page calls `preventDefault` in time. The capture listener on `window` does so. The e2e runs in WebKit to verify.
- **Titles only, not episodes or tracks:** this matches the Search page, so results agree. A non-goal for now.

## Migration Plan
None: web-only, and additive.
