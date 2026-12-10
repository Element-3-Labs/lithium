## Why

The web plays music through the person's equalizer (Web Audio in the browser), but the Apple TV app says "Not available on Apple TV": AVPlayer has no equalizer of its own. The server already converts music for AVPlayer when it must, so it can apply the same curve while converting.

## What Changes

- The equalizer's presets and how a song's curve is chosen (`PRESETS`, `equalizerChoice`, `curveFor`) move to `@lithium/core`, unit-tested there; the web imports them from it.
- A playback request can carry an equalizer curve (ten gains and a preamp). The server checks it (each gain and the preamp within ±12 dB). A curve that isn't flat forces a conversion (no direct play, no audio copy) and FFmpeg applies it with the same filters as the web's Web Audio graph: a low shelf at 31 Hz, peaking bands at Q 1.41, a high shelf at 16 kHz, and the preamp. A flat curve, or none, changes nothing: songs still play as their original files.
- The Apple TV app reads the person's equalizer, picks a song's curve from its genres as the web does, and sends it with each song's playback request. Changing the equalizer during a song restarts the song's session where it is. "About this song" says which preset plays and why. The Playback settings stop saying the equalizer isn't available on Apple TV.
- The web's equalizer settings, the README and the website's docs say the Apple TV app plays with the equalizer too.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `streaming`: a playback request may carry an equalizer curve, applied while converting.
- `tv-apps`: the Apple TV app plays music with the person's equalizer.

## Impact

- Server: `playback/decide.rs` (request field, decision), `playback/command.rs` (audio filters), `api/stream.rs` (validation); OpenAPI schema and `packages/api-client`.
- `packages/core` gains `equalizer.ts`; `apps/web/src/lib/equalizer.ts` re-exports it.
- Apple TV: `components/music/MusicPlayer.tsx`, `NowPlaying.tsx`, `settings/playback.tsx` (the availability text only; the equalizer's controls there are another change's).
- Songs played on Apple TV with an equalizer on are converted (AAC in HLS), so they start a little later than a file played as it is.
