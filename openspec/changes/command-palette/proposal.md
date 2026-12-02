# Proposal

## Why
Getting to a title or a page takes several clicks: open Search, type, pick; or scroll the sidebar to a library or an admin page. People who use the keyboard want one box that goes anywhere, like the command palette of code editors, but plainer: no prefixes or syntax to learn. This serves the web UI goals (PRD W-x: navigation, search) on computers; TVs keep their D-pad navigation.

## What Changes
- **Opening:** a **command palette** opens with **Cmd+P** (Mac) or **Ctrl+P** (Windows, Linux), and from a "Search or jump to…" entry at the top of the navigation. It replaces the browser's print shortcut inside Lithium.
- **Before typing,** it shows:
  - **Recent** titles (opened on this device);
  - **Go to:** Home, Search, Discover, Calendar, Requests, each library, playlists, Settings, Profiles, and for admins their servers' pages;
  - **Actions:** play or pause the music, turn advanced settings on or off, switch profile, sign out, and for admins scan all libraries.
- **While typing,** it shows:
  - **Titles** from every signed-in server, merged like the Search page;
  - the places and actions that match (forgiving matching: "mov" finds Movies, "dl set" finds Download settings);
  - a last row, "Search for "…"", that opens the full Search page.
- **Keyboard and accessibility:** arrows move, Enter opens, Esc closes and returns focus. It's built as an accessible combobox with grouped options.
- **Where it's off:** in TV mode, and over the full-screen player.

## Capabilities

### New Capabilities
- `command-palette`: opening it, what it lists with and without a query, how results are chosen, keyboard use and accessibility.

### Modified Capabilities
None.

## Non-goals
- TV and remote use (TVs have the sidebar and D-pad).
- Custom shortcuts, or a list of all keyboard shortcuts.
- Searching episodes, tracks or people (the title search covers top-level titles, as the Search page does).
- Server-side changes: it uses the existing search endpoint.

## Impact
- **Web:**
  - a new `lib/commandPalette.ts` (the open state, places, actions, recent titles and fuzzy matching) and `components/CommandPalette.tsx`;
  - `layouts/Default.tsx` (mounts it and the shortcut);
  - `components/AppNav.tsx` (the entry);
  - `pages/title/[ref].tsx` (records recent titles).
- **No new dependency,** and no server change.
- **Tests:** unit tests and e2e `palette.mjs` (Chrome and WebKit).
