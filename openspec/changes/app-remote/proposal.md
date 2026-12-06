# Proposal

## Why
People often have several Lithium apps open at once: the desktop app, a browser tab, the living-room TV. Today one app can drive another only in two narrow ways:
- casting one video it sent itself;
- through an AI agent (the `app_*` MCP tools), which no person can use directly.

So you can't see what your other apps play, or pause the music on the other computer, or move a queue from one app to another.

This change adds a remote for people: from any app, see your other open apps and control them. The desktop tray (the next change, `desktop-tray`) reuses it as its "Other apps" section. It serves the client-app goals (PRD §8): one app for every screen, the device in hand as the remote (G9 LAN, W-x playback).

## What Changes
- **Every signed-in app reports what it plays, in a structured form:**
  - the item, title, subtitle and poster;
  - video or music;
  - position (with when it was read), duration, paused and volume;
  - what it can do (next, previous, seek).
  - The text `now_playing` stays for agents.
  - Reports no longer depend on "Let agents control this app". That setting now only decides whether **agents** may command the app.
- **New player controls for an app:**
  - `toggle`, `seek {position}`, `volume {level}` and `jump {index}`, plus the existing pause, play, next, previous, stop, louder, softer and mute.
  - They act on whatever plays, video included (today only the music queue).
- **A new `queue` command** edits another app's queue: move, remove, clear what's next, shuffle, repeat.
- **A new `play` command** starts a queue on another app (items, the one to start at, a position). Agents use it; the Remote panel doesn't.
- **A live list:** when one of your apps reports, your other apps get an `app.report` event, so the remote follows without polling.
- **The Remote panel** (web UI, every platform):
  - lists your other open apps, with what each one plays;
  - choosing one puts this app's player bar and queue in control of it: play/pause, scrubber, previous/next, volume, its queue (play from, reorder, remove, clear), shuffle and repeat; the player's "Your other apps" button names the app;
  - it is opened from "Your other apps" in the profile menu (shown only while you have another app open), from the command palette, and from a "Your other apps" button in every player;
  - it works with a D-pad.
- **Whose apps:** in the Remote panel a person sees and controls **only their own apps**, admins included. Agents keep their current rule (admins may command everyone's apps).

## Capabilities

### New Capabilities
- `app-remote`: structured reports of what an app plays, the live `app.report` event, the extended player and `play` commands, whose apps a person may control, and the Remote panel.

### Modified Capabilities
(none in `openspec/specs/`. The agent rules this change touches belong to `agents-api-mcp`, which hasn't been archived yet; `app-remote` restates the rule it changes: reports are always sent, and the agent setting only gates agents.)

## Non-goals
- Controlling a friend's apps, or apps signed in to another server.
- Audio and subtitle track choice for a remote app's own playback. Casting keeps those for what you cast.
- Moving a video's queue (series up-next) between apps. A video moves as one title, through casting.
- The desktop tray itself (`desktop-tray`).
- Keeping the list of open apps across server restarts (it stays in memory, as today).

## Impact
- **Server:**
  - `crates/lithium-server/src/api/apps.rs`: `AppReport.playing`, the new commands and their validation, and the person/agent rule;
  - `events.rs`: the `app.report` fan-out to the person's other sessions;
  - the OpenAPI schema, and `packages/api-client` regenerated;
  - MCP's `app_player` gains the new controls.
- **Web:**
  - `lib/mediaSession.ts`: the current `NowPlaying` becomes a store;
  - `QueuePlayer.tsx` and `MediaPlayer.tsx` set it, and the music player gets a cast button;
  - `lib/agentControl.ts` reports and runs commands through that store;
  - new `components/RemotePanel.tsx`, a button in `AppNav`, and a palette action.
- **Tests:** server integration tests (`tests/it/apps`), vitest for the command handling, and an e2e where one browser context controls another.
