# Design

## Decisions
- **Split:** `MediaPlayer.tsx` keeps the session logic (open, seek, report, native hand-off, per-server API). The UI moves to `components/player/`: `Controls`, `Scrubber`, `SettingsPanel`, `PauseOverlay`, `StreamInfo`, `EpisodeList`, `UpNext`, `SkipButton`.
- **Pure helpers, unit-tested:** `lib/playerKeys.ts` maps a key and the player's state to an action. `lib/playerTime.ts` gives remaining time, ends-at and buffered ranges on the session timeline.
- **Episode context:** the title page knows the merged season (`mergeChildren`), so it passes `episodes`, `current` and a `play(source)` callback into the player. The next episode is the following merged child, or the next season's first, which the title page resolves through the show's merged seasons.
- **Markers:** they are read from `ItemDetail.markers` when present (optional field), so this change ships the buttons before the server detects anything.
- **Remembered on the device:** volume, mute and subtitle size (`localStorage`, guarded).
