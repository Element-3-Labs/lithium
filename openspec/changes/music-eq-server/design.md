## Context

The web's equalizer is ten Web Audio biquads (a low shelf at 31 Hz, peaking filters at Q 1.41, a high shelf at 16 kHz) after a preamp gain, set per song from the person's settings and the song's genres (`apps/web/src/lib/equalizer.ts`). The Apple TV app plays songs through AVPlayer, which has no equalizer; most songs play as their original files (`APPLE_MUSIC`), others as AAC in HLS converted by the server (`playback/decide.rs`, `command.rs`).

## Goals / Non-Goals

**Goals:** the Apple TV plays songs with the same curve the web would, and shows it in "About this song"; default playback (equalizer off) stays direct and lossless.

**Non-Goals:** crossfade; the equalizer's controls on the Apple TV's Playback settings (another change, `appletv-settings-parity`); casting and other players.

## Decisions

- **The server applies the curve (option A), not a native audio tap (option B).** An `MTAudioProcessingTap` on AVPlayer would need a native module and doesn't see HLS audio (checked: a tap on an HLS item gets no frames), so converted songs would play without it. Server-side, one FFmpeg filter chain covers every song and every later client.
- **Only a curve that changes the sound converts.** The request's curve is dropped when flat; otherwise it turns off direct play and audio copy, and the decision carries it to FFmpeg. The client sends no curve when off or flat, so nothing changes for anyone not using the equalizer.
- **FFmpeg filters mirror Web Audio.** `volume=<preamp>dB`, `lowshelf=f=31:t=s:w=1`, `equalizer=f=<band>:t=q:w=1.41`, `highshelf=f=16000:t=s:w=1`. Web Audio's shelves use the Audio EQ Cookbook with slope 1, its peaking filters the given Q: FFmpeg's biquads use the same cookbook formulas. Bands at 0 dB are left out (they change nothing).
- **AAC, not ALAC, for lossless sources on Apple TV.** Apple's player plays FLAC inside HLS silently, though it loads and its clock runs, and the same can't be ruled out for ALAC from here: the simulator's audio can't be recorded and AVFoundation decodes FFmpeg's FLAC and ALAC fMP4 alike outside HLS. A silent song would be worse than a lossy one, so conversions stay AAC (192 kb/s stereo) and the loss is a `shortcut:` in `decide.rs`.
- **Shared logic in `@lithium/core`.** `PRESETS`, `equalizerChoice`, `curveFor` (and `isFlat`) move to `packages/core/src/equalizer.ts` with their tests; the web re-exports them, the Apple TV imports them.
- **A new curve restarts the song where it is**, 500 ms after the last change (sliders move a lot). The Apple TV reads the equalizer on start and again on `me.synced` (the server's event after any change to the person's data).

## Risks / Trade-offs

- [Songs with an equalizer start later on Apple TV (a conversion, ~1–2 s) and seek by restarting] → Only with the equalizer on; off, nothing changes.
- [Lossless songs lose to AAC with the equalizer on] → Said in the docs; ALAC can replace AAC once checked on a real Apple TV.
- [More conversions on the server] → One audio-only FFmpeg per playing song: cheap, and bounded by the existing conversion limit.
