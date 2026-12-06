# Proposal

## Why

The desktop app stops when its window closes: music stops, and so does the server it runs for the household's other devices. Controlling what plays means bringing the whole window back. Music apps on desktop live in the menu bar or the system tray instead: a small player is always one click away, and closing the window doesn't end the music.

`app-remote` built what a tray needs: a store of what plays here (`nowPlaying`), the person's other open apps (`otherApps`) and the commands to drive them. This change puts them in the tray.

## What Changes

- **A tray icon** (the menu bar on macOS, the system tray on Windows and Linux), shown while the app runs.
  - Clicking it opens the **mini player** under it.
  - Right-clicking it opens a menu: "Open Lithium" and "Quit Lithium".
  - On Linux, where tray clicks don't reach apps, that menu also has "Show player".
- **The mini player**, a small window:
  - what plays here: artwork, title, subtitle, play/pause, previous/next, the timeline and the volume;
  - "Nothing playing" otherwise;
  - under the player, the songs coming next with their lengths; choosing one plays it, dragging one (or Alt+↑/↓) moves it;
  - an "Add" button: search the server's music and put a song, album or artist in the queue (play now, play next, at the end);
  - at the bottom, a "Your other apps" button (shown while another app is open), which opens the list of the person's other open apps, each with what it plays and a play/pause button;
  - "Open Lithium" and "Quit".
  - It hides when it loses focus or on Escape, and works with the keyboard alone.
- **Closing the window keeps Lithium running:**
  - music keeps playing and the local server keeps serving;
  - the first time, a notification says Lithium is still in the tray;
  - "Quit" (tray, menu or ⌘Q) ends it as before;
  - on macOS, clicking the Dock icon opens the window again.
- The mini player is a view: the main window plays and talks to the server, and the two windows exchange what plays and the commands through app events. The mini player opens no connection of its own, so it never shows up as another app.

## Non-goals

- Controlling another app's queue or timeline from the tray: that stays in the main window's remote.
- Removing songs from the tray's queue: the main window's queue panel does that.
- A setting to quit when the window closes.
- Starting Lithium at login.

## Impact

- **Desktop:**
  - `src-tauri/src/tray.rs` (new): the icon, its menu and the mini player window;
  - `main.rs`: keep running when the window closes, reopen it from the Dock;
  - `Cargo.toml`: the `tray-icon` feature;
  - `icons/tray.png`: a template icon;
  - `capabilities/default.json`: the `tray` window.
- **Web:**
  - `pages/tray.tsx` (new, no layout): the mini player;
  - `lib/desktopTray.ts` (new): the main window's side, which sends what plays and runs the commands;
  - `layouts/Default.tsx` installs it.
