# Tasks

## 1. Server

- [x] 1.1 Migration `0088_loudness.sql`; `loudness.rs` job (EBU R128 via ffmpeg, album energy mean); started at startup and after scans; unit tests
- [x] 1.2 `track_gain` / `album_gain` on items; OpenSubsonic `replayGain`; `PlaybackRequest.gain_db` converts (validated −40..20 dB); `Equalizer.leveling`; integration tests `tests/it/loudness.rs`
- [x] 1.3 Regenerate `packages/api-client`

## 2. Apps

- [x] 2.1 `packages/core` `levelGain`, `gainSplit`, with tests
- [x] 2.2 Web player: the gain in the Web Audio preamp; `gain_db` on iPhone and iPad (also for the song prepared ahead)
- [x] 2.3 Settings → Playback → Volume leveling
- [x] 2.4 Android TV: ExoPlayer volume for a cut, `gain_db` for a boost
- [x] 2.5 Apple TV: the same split in its music player, and the setting (lithium-c6)

## 3. Checks

- [x] 3.1 e2e `apps/web/tests/e2e/volume-leveling.mjs`
- [x] 3.2 All checks; e2e equalizer, now-playing, music, instant-music, queue
