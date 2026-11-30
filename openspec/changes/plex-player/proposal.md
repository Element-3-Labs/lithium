# Proposal

## Why

The player works, but it is bare next to what people know from Plex. Remaining time, a settings panel, an "Up next" for series, the episode list, keyboard shortcuts and stream details are all missing. On a TV, the player is the screen people spend most of their time on. (PRD §8 Player, W4.)

## What Changes

- **Control bar** (Plex layout):
  - **Left:** poster and title.
  - **Centre:** back 10 s, play/pause, forward 30 s, next episode.
  - **Right:** episodes, settings, volume slider, full screen.
  - **Times:** elapsed and remaining time, and "Ends at …".
- **Scrubber:** shows what is loaded, and the time under the pointer or focus.
- **One settings panel:** Audio, Subtitles (including Find subtitles…, and a subtitle size) and Quality.
- **Pause screen:** the picture dims and shows the title, episode or year, and the overview.
- **Stream info:** direct play, direct stream or converting, and why; the source's resolution, HDR, codecs, bitrate and size; the server.
- **Keyboard and remote:**
  - play/pause: Space or K;
  - back 10 s / forward 30 s: ← or J / → or L (when the controls are hidden on a TV);
  - volume: ↑ ↓;
  - F full screen, M mute, S subtitles, I info, N next episode;
  - Esc closes the open panel, else the player.
- **Volume:** remembered on the device.
- **Series:**
  - **Episode list:** a list of the season's episodes in the player.
  - **Up next:** a card with a 10-second countdown, 30 s before the end (or at the credits marker). It plays the next episode, the next season's first after a finale, preferring the same server.
- **Skip intro / Skip credits:** shown when the item has markers (added by a later change). Until then, nothing shows.

## Non-goals

- Preview thumbnails (change `trickplay-thumbnails`) and intro detection (change `intro-detection`).
- Casting, picture-in-picture, Watch Together.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `web-ui`: adds "Player controls", "Up next and episodes".

## Impact

- `apps/web/src/components/MediaPlayer.tsx` is split into `src/components/player/*`.
- New `src/lib/playerKeys.ts`.
- `src/pages/title/[ref].tsx` passes the episode context.
- Unit tests for keys and times, and a Playwright test of the player.
