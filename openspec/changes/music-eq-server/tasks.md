## 1. Shared equalizer logic

- [x] 1.1 Move `PRESETS`, `presetCurve`, `styleMatches`, `genrePreset`, `presetName`, `equalizerChoice`, `curveFor` (and a new `isFlat`) to `packages/core/src/equalizer.ts`; `apps/web/src/lib/equalizer.ts` re-exports them. Verify: `packages/core/tests/equalizer.test.ts` (moved from the web) passes, `pnpm --filter web exec tsc --noEmit` is clean

## 2. Server: the curve in conversions

- [x] 2.1 `PlaybackRequest.equalizer` (ten gains and a preamp), checked in `start_file` (±12 dB, 400 otherwise); a non-flat curve forces conversion (no direct play, no audio copy), says so in the reasons, and is kept in the decision. Verify: `crates/lithium-server/tests/it/equalizer.rs` (`a_curve_that_changes_the_sound_converts_the_song`, `a_playback_request_s_curve_is_checked`, `a_song_plays_through_the_curve_sent_with_it`)
- [x] 2.2 FFmpeg's audio filters for the curve, mirroring Web Audio, after the start padding. Verify: `ffmpeg_applies_the_curve_as_web_audio_does` (the arguments, and FFmpeg accepting the chain)
- [x] 2.3 Regenerate the API client (`pnpm generate:api`). Verify: `PlaybackRequest.equalizer` in `packages/api-client/src/schema.d.ts`

## 3. Apple TV

- [x] 3.1 `lib/equalizer.ts`: the person's equalizer by server, read on start and on `me.synced`. The song's playback request carries its curve (`curveFor` with its genres and its album's and artist's) when not flat; a new curve restarts the song where it is. Verify: `pnpm --filter appletv typecheck && pnpm --filter appletv test`; in the simulator, a song with Rock on plays converted
  - Code done; not checked in the simulator: typecheck and tests pass, and the server side is covered by `a_song_plays_through_the_curve_sent_with_it` (a FLAC with Rock on plays converted, flat plays direct). The simulator run needs the native app built and a remote; still to do.
- [ ] 3.2 "About this song" shows the preset and why (or Off) and the curve drawn small; the Playback settings' Equalizer card shows On/Off and the web's sentence instead of "Not available on Apple TV" (its controls are `appletv-settings-parity`'s). Verify: simulator screenshots of both. Checked 2026-12-11: the Equalizer card (On) in the simulator, and a song played with Rock goes through the server's conversion (HLS) and on to the next. Left: "About this song" opens from the full player, which needs a remote press (app commands can't open it)
  - Code done; not checked: no simulator screenshots taken (typecheck and tests pass). The Playback settings keep `appletv-settings-parity`'s controls (on/off, preset for all music, Flat), whose changes now reach the playing song at once.

## 4. Documentation

- [x] 4.1 The web's equalizer sentence (`EqualizerSettings.tsx`), the README, `apps/appletv/README.md` and the site's `docs/music.md` say the Apple TV app plays with the equalizer. Verify: `node tests/e2e/run.mjs equalizer` passes
