## 1. Shared code

- [x] 1.1 `playerTime` (remaining, endsAt, bufferedRanges, upNextAt, tileAt) moved to `@lithium/core` with its tests; the web imports it
- [x] 1.2 `player.ts` in core: the ⟲/⟳ and scrubber steps, the 800 ms settle, `hideAfter`, `skipAt`, `qualities`, `trackLabel`, `subtitleLabel`, `versionLabel`, `streamInfoRows`, a WebVTT parser (`parseVtt`, `cueAt`), with tests; the web's Controls, Scrubber, SettingsPanel, StreamInfo and MediaPlayer use them
- [x] 1.3 `languageName` names languages without `Intl.DisplayNames` (Hermes on tvOS): "French", not "fre"

## 2. Apple TV player

- [x] 2.1 AVPlayer without its own controls (`player/Player.tsx`); loading, buffering and the end reported
- [x] 2.2 Controls: top gradient (Close player, Play on another screen, Stream info); bottom bar (scrubber, elapsed, Ends at, time left; title and episode line linking to their pages; ⟲ 10, Play/Pause focused on open, ⟳ 30, Next episode; Episodes, Settings)
- [x] 2.3 Scrubber: buffered range, sprite thumbnails (`/files/{id}/thumbnails`), OK to adjust, 10 s / held 30 s steps, 800 ms settle, Menu cancels
- [x] 2.4 Controls hide after 3 s (5 s paused); any press shows them; Play/Pause on the remote toggles
- [x] 2.5 Hidden controls: click or swipe left/right seeks 10 s back / 30 s ahead (held: 30 s steps), applied after 800 ms; OK plays or pauses
- [x] 2.6 SkipButton (markers), UpNext (`upNextAt`, 10 s countdown, Play now, Cancel), PauseOverlay
- [x] 2.7 Side panels: Settings (Audio, Subtitles, Subtitle size, Quality), Stream info (`/files/{id}/info`), Episodes (the season, the one playing marked and focused)
- [x] 2.8 Subtitles drawn by the app from the WebVTT track, at the web's sizes (kept on the device); image subtitles burned in by the server (a restart, as the web); the person's subtitle preference on open
- [x] 2.9 Progress saving (and the title page waiting for it) and the cast receiver kept; casting the title elsewhere from the player closes it

## 3. Checks

- [x] 3.1 `pnpm typecheck && pnpm test`
- [x] 3.2 tvOS simulator build, installed and launched
- [ ] 3.3 `apps/web/tests/e2e/appletv.mjs` passes, with the player flows (controls, Play focused, panels, audio names, pause screen, Back saves, remote seek, episode player) — not run: after the macOS update, XCUITest cannot attach to the simulator until Xcode's first-launch packages are installed (`xcodebuild -checkFirstLaunchStatus` = 69), which needs an admin. The script parses (`node --check`).
- [ ] 3.4 `apps/web/tests/e2e/appletv-parity.mjs` with the player (controls, paused) and its Settings panel side by side — not run, same reason. The script parses.
- [ ] 3.5 The black picture seen in an earlier simulator capture during HLS playback: not reproduced or ruled out yet (needs the simulator driven, same blocker). AVPlayer no longer draws through AVPlayerViewController (`controls={false}`), so a capture now shows the app's own layer.

## Remaining differences

Deliberate, or until a later phase:

- No volume, mute or full-screen buttons: the TV's own remote sets the volume, and the player is always full screen.
- No "Find subtitles…" in Settings (subtitle search is a dialog with a keyboard; later).
- Seeking a converted stream restarts the server's session at the new place (AVPlayer treats the growing playlist as live), as the web does on Apple's player.
- With the controls hidden, left/right clicks are applied 800 ms after the last one (the web seeks at each press), so a run of clicks restarts a conversion once.
- With the controls hidden, a Skip button takes the focus so OK skips (the web leaves the focus on Play).
- Controls shown again start on Play/Pause (the web keeps the last focused control).
- The server gives no intro/credits markers yet, so Skip never shows, on the web either.
- Streaming-only copies still can't play on the TV (no torrent streaming in the TV player yet).
- Hovering the title shows no card (no pointer on a TV).
