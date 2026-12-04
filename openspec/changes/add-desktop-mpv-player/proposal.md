# Proposal

## Why

On desktop the app plays video in the web view's `<video>` element. The web view cannot play MKV, DTS, TrueHD or (on most systems) HEVC/HDR, so the server remuxes or transcodes files that a desktop computer could play directly. The PRD platform table (§8, desktop row) and risk R3 call for libmpv on desktop, with HTML5/hls.js as the fallback. Home-theatre users also expect two things Plex HTPC offers: bitstreaming Dolby/DTS to an AV receiver, and matching the display refresh rate to the video.

## What Changes

- The desktop app plays video through libmpv, drawn in the app window under the app's controls. The existing HTML5/hls.js player stays as the fallback when libmpv cannot load.
- With mpv, the desktop app reports mpv's full capabilities (MKV/MP4/WebM/MOV/TS; H.264, HEVC, VP9, AV1; AAC, AC3, E-AC3, DTS, TrueHD, FLAC, Opus, MP3, Vorbis; 8 channels; HDR when the display supports it). The server's existing playback decision then picks direct play for these files (FR-4: direct play first).
- A new desktop **Playback** section in Settings holds two expert settings, shown when the account's **Advanced** switch (top of Settings) is on, both off by default and saved on this computer:
  - **Audio passthrough**: Dolby (AC3, E-AC3, TrueHD/Atmos) and DTS (incl. DTS-HD) go to the receiver untouched.
  - **Match refresh rate**: during playback the display switches to the mode closest to the video's frame rate, and the previous mode comes back when playback ends or the app quits.
- The first task is a spike that confirms libmpv works inside the Tauri window on macOS, Windows and Linux (R3) before the rest is built.

## Non-goals

- No change to TV clients (AVPlayer/ExoPlayer) or to the browser web UI.
- No server change: the playback decision already uses the capabilities the client sends.
- No refresh-rate matching on Linux Wayland (no portable API). X11, macOS and Windows only.
- No mini player, media keys, skip intro or subtitle styling: separate changes.
- No in-app installer for libmpv on Linux: the package declares it as a dependency.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `desktop-app`: adds native playback with libmpv and its fallback, desktop playback capabilities, and the audio passthrough and refresh-rate matching settings.

## Impact

- `apps/desktop/src-tauri`: libmpv binding (small private FFI module; render API on macOS and Wayland, `wid` on Windows and X11), a native video surface under the web view (transparent window: `macOSPrivateApi` on macOS), new commands (load/play/pause/seek/track/stop + events), display-mode switching per OS, libmpv bundled in the macOS/Windows packages and declared as a deb dependency, new command permissions in `capabilities/default.json`.
- `apps/web/src/components/MediaPlayer.tsx`: hands the session to mpv on desktop (the way `playNative` hands it to ExoPlayer on Android) and keeps its Plex-style controls drawn over the video; the `<video>` + hls.js player stays as the fallback.
- `apps/web/src/lib/capabilities.ts`: returns mpv's capabilities when mpv is available.
- `apps/web/src/pages/settings`: a desktop-only Playback section; values in `localStorage`.
- Licences: Lithium is FSL-1.1-ALv2: libmpv must be an LGPL build, dynamically linked (replaceable by the user), never a GPL build.
- PRD: FR-4 (direct play first), G11 (standard codecs), §8 desktop row, R3.
