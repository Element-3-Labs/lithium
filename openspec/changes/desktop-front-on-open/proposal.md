## Why
"Open in Lithium" from Raycast (or an agent, or another of the person's apps) opens the page in the desktop app, but the window stays where it is: on another macOS Space, behind other windows, or minimized. The person has to go find it.

## What Changes
- When the desktop app opens a page because another app, Raycast or an agent asked it to, it brings its main window forward: restored if minimized, shown if hidden in the tray, and focused. Focusing it switches to its Space on macOS (with the system's default "switch to a Space with open windows") and to its virtual desktop on Windows.
- Only navigation does this; remote playback controls (pause, next, volume) never take the focus.

## Impact
- `apps/web`: `lib/desktop.tsx` (`bringToFront`, reusing the desktop's `tray_open_main` command), `lib/agentControl.ts`.
- No server or Raycast change.
