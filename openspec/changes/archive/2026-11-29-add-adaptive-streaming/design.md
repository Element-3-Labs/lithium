# Design: add-adaptive-streaming

## Context
Media info is probed once and cached (`media::probe`, `media_files.probe`). Direct play uses `ServeFile`. Auth is cookie/bearer; native HLS players and AVPlayer cannot send our headers.

## Decisions

- **D1 Pure decision function** (`playback/decide.rs`): `decide(&MediaInfo, &Request) -> Decision`, table-tested. The FFmpeg arguments are built by another pure function (`playback/command.rs`) from the decision, so both are unit-testable without FFmpeg.
- **D2 One session per start position.** FFmpeg runs `-ss <start>` before `-i` and writes an EVENT HLS playlist with 4 s fMP4 segments. Seeking outside the produced range starts a new session; the client keeps `timeline = session.start + currentTime`. This avoids keyframe-alignment problems when copying video (Plex's approach). With copied video the actual start is the keyframe before `start`; the drift (≤ GOP) is acceptable.
- **D3 Session URLs are capabilities.** 128-bit random ids; routes under `/api/v1/playback/{id}/…` are outside the auth layer and look the session up (404 otherwise). They live at most 60 s idle.
- **D4 Audio targets.** FLAC in fMP4 (`-c:a flac -strict -2`) when the client lists `flac` and no cap; else AAC (192 kb/s stereo, 512 kb/s 5.1). Channels = min(source, client max). Copy when the client plays the source codec.
- **D5 Video targets.** Copy when codec, height and HDR fit. Otherwise HEVC Main10 HDR10 (`hevc_videotoolbox -profile:v main10` / `libx265 hdr10=1`) for HDR sources on HEVC+HDR clients, else H.264 high (`h264_videotoolbox` / `libx264 veryfast`), `yuv420p`, tone-mapped with `zscale…tonemap=hable` for HDR sources. Keyframes every 4 s (`-force_key_frames expr:gte(t,n_forced*4)`). Bitrate: original quality → min(source, 40 Mb/s 4K, 20 Mb/s 1080p); cap → 85 % of the cap minus audio.
- **D6 Encoder detection** at start: try a 1-frame encode of a test pattern with each candidate; keep the first working per codec. VAAPI needs hardware upload filters; left for later (software fallback works everywhere).
- **D7 Subtitles.** Text → `ffmpeg -ss start -i file -map 0:<idx> -f webvtt -` streamed. Image → `-filter_complex [0:v][0:<idx>]overlay` forcing transcode.
- **D8 Web player.** hls.js (Apache-2.0) when the browser lacks native HLS; `startPosition: 0` for EVENT playlists. Capabilities from `canPlayType`/`MediaSource.isTypeSupported`, `matchMedia('(dynamic-range: high)')`, and `AudioContext.destination.maxChannelCount`.

## Risks / Trade-offs
- [FLAC in fMP4 is less common than AAC in HLS players] → covered by the e2e test in Chrome; AAC fallback is one decision change away.
- [Copied video starts at the previous keyframe] → small offset; acceptable for direct stream.
- [Tone-mapping in software is CPU-heavy for 4K] → scale before tone-mapping; hardware tone-mapping later.
