# Design

## Context

- The desktop shell (`apps/desktop/src-tauri/src/main.rs`) is a single `main` window running the client's web build, with two commands (`start_server`, `open_server_ui`) and only `core:default` permissions.
- The client chooses its player per platform file: `src/player/Player.web.tsx` (`<video>` + hls.js) on desktop, `Player.tsx` (react-native-video) on TV, both behind `PlayerProps` (`url`, `hls`, `seekTo`, `subtitle`, `onTime`, `onEnd`, `onError`). `isDesktop` (`src/lib/desktop.web.ts`) detects Tauri.
- `src/lib/capabilities.web.ts` probes the web view. The server's `playback/decide.rs` already understands `dts`, `truehd` and every codec mpv needs. **No server change.**
- Stream URLs are authorized by the playback session id in the path (`api/stream.rs`), so mpv can open them with no extra headers.
- The client has no settings screen yet; device values live in `src/lib/storage`.

## Goals / Non-Goals

**Goals:** direct play of everything mpv decodes; bitstream audio; display-mode matching; graceful fallback.

**Non-Goals:** mpv's own on-screen controller (the app keeps its own controls, so they work the same with a D-pad); hardware-decoding options in the UI (mpv `hwdec=auto-safe` is the fixed default).

## Decisions

### 1. libmpv in-process through the `libmpv2` crate, drawn into a native child view under a transparent web view
mpv renders into a native view (NSView / HWND / X11 window) placed behind the web view; the web view's background is transparent while the player screen is open, so the app's controls draw on top.
- *Alternatives:* (a) the render API (OpenGL into a texture the web view shows): copying frames into the web view is slow and loses HDR. (b) a separate `mpv` process with `--wid`: needs a shell-like process API and an mpv binary per OS, against the "narrow permissions" requirement and harder to bundle. (c) a community `tauri-plugin-mpv`: the spike (task 1) checks whether one is maintained and works on the three OSes; if so, use it instead of our own binding.
- The spike decides between (1) and (c) and records the result here before task 2.

### 2. Thin command surface, no generic "set mpv property"
Commands: `mpv_load(url, start, audio, passthrough, match_rate)`, `mpv_command(pause|play|seek|audio|subtitle)`, `mpv_stop()`, and events `mpv://time`, `mpv://end`, `mpv://error`. Only these are allowed in `capabilities/default.json`. A generic property setter would let the web view change mpv options such as `script` or `input-ipc-server`, which break the narrow-permission guarantee.

### 3. `Player.desktop` chosen at runtime, not by file extension
React Native picks files by platform, and desktop and browser are both `web`. `Player.web.tsx` checks `isDesktop && mpvAvailable()` (a command that returns whether libmpv loaded) and renders `MpvPlayer`, else the existing `<video>`. `capabilities()` uses the same check, so the server and the player always agree.

### 4. Subtitles
External VTT tracks the server already offers are added with `sub-add`; embedded subtitle tracks play from the file itself (direct play keeps them), so the picker lists both.

### 5. Passthrough = mpv `audio-spdif=ac3,eac3,dts,dts-hd,truehd`
It is set at load time from the saved setting. Capabilities don't change: mpv decodes these codecs anyway, so turning passthrough on or off never changes the server's decision.

### 6. Refresh-rate matching in the Rust shell, per OS
After the file loads, read mpv's `container-fps`. Pick the mode with the same resolution on the window's current display: exact rate (±0.01 Hz) first, then the lowest integer multiple, else no switch.
- macOS: `CGDisplayCopyAllDisplayModes` / `CGDisplaySetDisplayMode`.
- Windows: `EnumDisplaySettingsW` / `ChangeDisplaySettingsExW` with `CDS_FULLSCREEN` (Windows reverts it if the app crashes).
- Linux X11: XRandR through the `x11rb` crate. On Wayland, skip.
The previous mode is stored in the shell state and restored on `mpv_stop`, window close and app exit (same exit hook that stops the server). The picking logic is a pure function with unit tests; the OS calls stay thin.

### 7. Settings stored on the device
Passthrough depends on the receiver attached to *this* computer, so `lib/storage` holds the settings, not the user's server profile. The Playback settings screen is reached from the desktop home next to "Server settings". It has an Advanced switch, per AGENTS.md "expert options behind Advanced".

## Risks / Trade-offs

- [libmpv inside the web view window misbehaves on one OS (R3)] → the spike comes first; the fallback player covers any OS where it fails, and that OS reports web-view capabilities.
- [Transparent web view + native view z-order differs per OS (WebView2 vs WKWebView vs WebKitGTK)] → the spike validates all three; on failure, the fallback is a borderless child window for video, owned by the main window.
- [Bundle size +~30–60 MB for libmpv on macOS/Windows] → accepted for direct play; Linux uses the system `libmpv2`.
- [Display-mode switch blanks the screen for 1–2 s] → only when the user turns matching on; it's Advanced and off by default.
- [libmpv licensing] → bundle an LGPL build (no GPL-only components) so the app's licence obligations stay clear; documented in the desktop README.

## Migration Plan

Nothing to migrate: new settings default to off, and without libmpv the app behaves as today. Rollback = remove the mpv check, and the web player takes over.
