# Proposal

## Why

The command palette drives Lithium from the keyboard, but only from inside the app, and only for what one screen offers. People who run a server want, from Raycast and from the palette alike, the everyday jobs of running it: playback and the queue, finding a title to play or queue, downloads, requests, the server's gauges and jobs, refreshing libraries, adding to wanted, continuing what they watch, moving playback to another device.

Two separate lists would drift apart. One catalog of commands, shared by the palette and Raycast, keeps them the same.

The server already relays commands to open apps (`GET /api/v1/apps`, `POST /api/v1/apps/{id}/command`) and has REST endpoints for every server job. Raycast reaches both with an API token. Today, managing downloads or requests needs a `full` token, which can also change settings, users and tokens: too much to keep in a launcher.

## What Changes

- **A command catalog** (`packages/core/src/commands`), UI-agnostic. A command is a row (label, group, hint, icon, detail) that either runs or opens a list of commands. It covers:
  - **Playback:** play/pause, next, previous, shuffle, repeat, volume, the queue (play, remove, play next), and moving playback to another app.
  - **Titles:** search every server; play, play next, add to queue, open, mark watched; continue watching; recently added. Titles not in a library can be requested, or added to wanted by an admin.
  - **Per server, for admins:**
    - downloads: pause, resume, move to top, remove, remove with files, pause or resume all, remove finished;
    - requests: accept, refuse, refuse with a reason;
    - jobs: cancel, pause, resume;
    - live stats;
    - libraries: scan, fill in missing info, replace info;
    - the wanted list.
- **The palette renders the catalog**, with drill-in levels (Back with ← or Esc), questions (a reason) and confirmations.
- **Raycast renders the same catalog.** It has:
  - several servers, each with its own token;
  - commands for the whole catalog, Search, Downloads, Requests, Jobs and Server Stats;
  - two menu bars: Now Playing and Activity;
  - the hotkey commands Play/Pause, Next and Previous;
  - Ask Lithium.
- **Apps report the palette's fixed rows** as actions: Go to, views and actions. Sign out, feedback and "Control another app" are left out.
- **A new token level, Manage**, between Control and Full. It adds downloads, request decisions, jobs, scans, info refreshes and wanted. It still needs an admin, and never reaches settings, users, libraries or tokens.
- **The app command `queue` can add titles** (`next`, `append`) without replacing the queue.

## Capabilities

### New Capabilities
- `command-catalog`: one set of commands for the palette, Raycast and agents; the Manage token level; queue additions.

### Modified Capabilities
None.

## Impact

- **Server:**
  - `auth.rs`: the Manage scope;
  - a migration to widen the `sessions.scope` check;
  - `api/apps.rs`: the queue additions;
  - OpenAPI.
- **Shared code:** `packages/core/src/commands/*`.
- **Web app:**
  - `CommandPalette.tsx` and `lib/commandPalette.ts`;
  - `lib/agentControl.ts`, which runs local commands and the queue additions;
  - the token settings.
- **Raycast:** `apps/raycast` (new).
- **Docs:** `raycast.md`, `mcp.md`, the token docs.
