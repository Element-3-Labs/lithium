## Why

Phase 4 of making the Apple TV app match the web UI's TV mode 1-for-1. The TV's player was AVPlayer's own transport bar with a top strip of Back, "Audio: fre" and "Subtitles: …" buttons: no scrubber thumbnails, no "Ends at", no skip, Up next, pause screen, episodes or stream info, and tracks named by their codes.

## What Changes

- The player's pure rules move into `@lithium/core` with their tests: `playerTime` (`remaining`, `endsAt`, `bufferedRanges`, `upNextAt`, `tileAt`), and a new `player.ts` (the ⟲ 10 s / ⟳ 30 s and scrubber steps, the 800 ms settle, `hideAfter`, `skipAt`, `qualities`, `trackLabel`, `subtitleLabel`, `versionLabel`, `streamInfoRows`, a WebVTT parser). The web imports them, with no behaviour change.
- `languageName` names languages where `Intl.DisplayNames` is missing (Hermes on tvOS), so tracks read "French", not "fre".
- The Apple TV player draws the web's controls instead of AVPlayer's:
  - the top gradient: Close player, Play on another screen, Stream info;
  - the bottom bar: the scrubber with the thumbnail preview (`/files/{id}/thumbnails`), elapsed time, "Ends at …" and time left; the title (and episode line); ⟲ 10, Play/Pause (focused on open), ⟳ 30, Next episode; Episodes and Settings.
  - They hide after 3 s (5 s paused); any press shows them again.
- The Siri Remote: hidden controls, a click or swipe left/right moves the position 10 s back or 30 s ahead (held: 30 s steps), applied 800 ms after the last one; on the scrubber the same, OK applies at once. Play/Pause toggles; select on the hidden controls toggles too (Play is focused); Menu closes a panel, else the player.
- Skip intro / Skip credits (when the server gives markers), Up next with the web's timing and 10 s countdown (Play now, Cancel), and the pause screen (Paused, title, episode line, overview).
- Side panels, as the web's sheets and dialog: Settings (Audio, Subtitles, Subtitle size, Quality), Stream info (`/files/{id}/info`), Episodes (the season, the one playing marked and focused).
- Subtitles are drawn by the app from the WebVTT file (AVPlayer offers no size), at the web's three sizes, kept on the device.
- Progress saving (and the title page waiting for it) and the cast receiver stay as they were.
- e2e: `appletv.mjs` walks the player; `appletv-parity.mjs` adds the player with its controls and the Settings panel.

## Capabilities

### New Capabilities

### Modified Capabilities
- `tv-apps`: the Apple TV app's video player matches the web UI's TV mode.

## Impact

- `@lithium/core` gains `playerTime` and `player`; the web's `lib/playerTime.ts` is gone, `lib/sources.ts` re-exports `versionLabel`.
- `apps/appletv`: `play/[file]` rebuilt; new `components/player/` (Controls, Scrubber, SidePanel, SettingsPanel, StreamInfo, EpisodeList, SkipButton, UpNext, PauseOverlay, Subtitles); `lib/series.ts` (the season and next episode); `PlayOn` gains a compact form; `player/Player.tsx` without native controls.
- No server change.
