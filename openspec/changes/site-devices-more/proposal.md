## Why

The Desktop, Tablet and Mobile pages each show one or two screenshots and a few text cards. They don't show what Lithium does best on each device, how to start, or how the devices compare.

## What Changes

- **Desktop:** the tray mini player and keeping titles offline, with screenshots; the download buttons; the keyboard shortcuts.
- **Tablet:** synced lyrics, a film playing, the remote for the TV, and the server overview, with screenshots.
- **Mobile:** synced lyrics, Home, Search, the remote for the TV, and the Downloads page, with screenshots.
- **Every device page:** three get-started steps linking to the docs, and a "Which device does what" table.
- **Corrections:** away from home, phones and tablets need a VPN or your own domain (they don't use remote access yet).
- **Screenshots:** a library with only titles that have real artwork, a month of play history, and rules for future captures in `apps/site/README.md`.
- **Web UI fixes found while capturing:**
  - the music bar's timeline shows by the bar's own width, not the window's;
  - the server overview's panels no longer overflow with long folder paths.

## Capabilities

### New Capabilities

### Modified Capabilities
- `website`: the device pages gain sections, steps and a comparison.

## Impact

- `apps/site`: the device content, `DeviceExtras.astro`, `TopicPage.astro`, the capture scripts, the screenshots, the credits and the README.
- `apps/web`: `MusicBar.tsx` and `overview/charts.tsx`.
