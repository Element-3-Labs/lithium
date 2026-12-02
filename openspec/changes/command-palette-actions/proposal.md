# Proposal

## Why
The command palette (`command-palette`) jumps to titles and pages, but it can't act on them. People want to say what to do, from the keyboard: "Play Muse" on Muse's page, "Shuffle Origin of Symmetry", "Resume Heat", "Next track", "Subtitles: Off" in the player, or "play muse" from anywhere. This makes the palette the fastest way to run the app with a keyboard (PRD W-x: navigation, playback).

## What Changes
- **Commands for what's open:**
  - **On a title page:**
    - play, shuffle, resume, from the beginning, or the next episode;
    - play next, add to queue, Favorites, Later, add to playlist;
    - mark watched, play on another screen;
    - for admins: fix match, fill in or replace info, change rating, scan the library.
  - **While music plays:** next and previous track, repeat, shuffle, clear and show the queue, and go to what's playing.
  - **In the video player:** audio tracks, subtitles, quality, skip intro or credits, next episode, play on another screen, full screen, stream info. The palette now opens over the player.
- **Actions on a result:** → or Tab on a result lists what can be done with it (the same actions as its "⋯" menu). ← goes back.
- **Verbs:** typing "play …", "shuffle …", "queue …", "play next …", "resume …", "watch …", "request …" or "open …" turns the matching titles into ready commands ("Play Muse").
- **More results:** albums, tracks, seasons and episodes (with their artist or show) and people, through a new server search.
- **Extras:**
  - **Library views:** "Unwatched Movies", "Recently added Music", "Shows by rating".
  - **Request:** "Request …" for titles not in a library, for people allowed to ask.
  - **Switching:** "Switch to <server>" and "Switch to <profile>".
  - **Shortcut hints:** commands that have a shortcut show it.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `command-palette` (from the `command-palette` change): commands for what's open, actions on results, verbs, deeper results, and the extras. It may now open over the video player.

## Non-goals
- Custom commands or shortcuts.
- TV and remote use.
- Running several commands in a row (macros).
- Download commands: they come with the downloads feature (`media-downloads`), which isn't merged yet.

## Impact
- **Web:**
  - `lib/commandPalette.ts` and `components/CommandPalette.tsx`;
  - `components/ItemMenu.tsx` (plain item actions);
  - the title page, `QueuePlayer` and `MediaPlayer` (their commands);
  - `CastButton` (opening the picker from outside);
  - `pages/profiles.tsx` (preselect a profile).
- **Server:** `GET /search/everything` in `api/search.rs`.
- **Tests:** server integration tests, web unit tests, and the e2e `palette.mjs`, extended.
