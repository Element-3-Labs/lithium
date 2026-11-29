# Proposal: add-adaptive-streaming

## Why

M1 serves files only as they are. Browsers cannot decode many real files: a 4K HDR HEVC MKV with Dolby Digital 5.1 audio played in Chrome without sound. The owner wants Lithium to be first class at streaming: any file plays with sound on any client, 4K and HDR are kept whenever the client can show them, audio stays lossless when possible, quality can be lowered on request, and subtitles work.

Implements PRD **FR-4** (direct play → direct stream → transcode, client capability profile), **FR-12** (quality on request) and the embedded-subtitle part of **FR-14**; pulled forward from M4. Serves the web UI now and the M2 apps (HLS for tvOS/Android) later.

## What Changes

- **Playback decision** per file and client: the client sends what it can play; the server picks the cheapest method that keeps the most quality: **direct play** (file as is), **direct stream** (video copied, container to HLS, audio copied or converted), or **transcode** (video re-encoded).
- **Quality rules:** 4K, HDR and lossless audio are preserved whenever the client supports them. Converted audio is **FLAC** (lossless, multichannel) unless the client lacks FLAC or a bitrate cap applies (then AAC). Re-encoded video is **HEVC 10-bit HDR10** for HDR-capable HEVC clients, otherwise H.264 with HDR tone-mapped to SDR. Resolution drops only for clients that cannot decode it or for a bitrate cap.
- **Quality on request:** Original (default), 20, 8, 4 or 2 Mbps, converted live.
- **Sessions:** FFmpeg writes HLS (fMP4) per playback session; seeking outside the produced range starts a new session at that point; idle sessions stop after a minute; concurrent conversions are capped. Session URLs are unguessable and short-lived, so native players can use them without headers.
- **Hardware acceleration:** the best working encoder is detected at start (VideoToolbox, NVENC, Quick Sync; software otherwise).
- **Subtitles:** text tracks are served as WebVTT; image tracks (PGS, VobSub) are burned in; forced tracks are selected by default.
- **Audio and subtitle track choice** from the player.
- **Web player:** uses the decision (hls.js where needed), shows its own audio/subtitle/quality menus, and explains the method in Advanced.
- **Config:** `ffmpeg` path, `hardware_acceleration` (`auto`/`none`), `max_transcodes`.

## Non-goals

- Bitstream passthrough of TrueHD/Atmos and DTS:X to receivers (apps, M2), downloading subtitles (OpenSubtitles, M4), multi-bitrate adaptive ladders in one playlist, hardware decoding, remote bandwidth detection (M5), torrent streaming (M4).

## Capabilities

### Modified Capabilities
- `streaming`: playback decision, sessions, quality, subtitles, hardware acceleration.
- `web-ui`: the browser player plays every file with sound through the decision instead of only saying a file cannot play.
- `server-runtime`: configuration gains `ffmpeg`, `hardware_acceleration`, `max_transcodes`.

## Impact

- **Server:** `src/playback/{mod,decide,command,encoders,session}.rs`, `src/api/playback.rs` additions and public session routes, `AppState.transcoder`, config.
- **Web UI:** `MediaPlayer.vue`, `utils/playback.ts`, hls.js dependency.
- **Runtime:** FFmpeg required for direct stream and transcode; temporary files under `<data>/transcode`.
