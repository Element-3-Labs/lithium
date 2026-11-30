# Design

## Context

- The desktop shell (`apps/desktop/src-tauri/src/main.rs`) is a single `main` window running `apps/web`'s build, with the `start_server` and `nearby_*` commands.
- `apps/web/src/components/MediaPlayer.tsx` owns the session (open, seek, progress) and draws the controls (`components/player/*`); it plays through `<video>` (native HLS on Apple, hls.js elsewhere) or hands the session to a native player (`lib/nativePlayer.ts`, ExoPlayer on Android). `isDesktop` (`lib/desktop.ts`) detects Tauri.
- `apps/web/src/lib/capabilities.ts` probes the web view. The server's `playback/decide.rs` already understands `dts`, `truehd` and every codec mpv needs. **No server change.**
- Stream URLs are authorized by the playback session id in the path (`api/stream.rs`), so mpv can open them with no extra headers.
- Settings pages live in `apps/web/src/pages/settings`; the account's Advanced switch sits at the top of them. Device-only values go in `localStorage`.

## Goals / Non-Goals

**Goals:** direct play of everything mpv decodes; bitstream audio; display-mode matching; graceful fallback.

**Non-Goals:** mpv's own on-screen controller (the app keeps its own controls, so they work the same with a D-pad); hardware-decoding options in the UI (mpv `hwdec=auto-safe` is the fixed default).

## Decisions

### 1. libmpv in-process, drawn inside the app window under a transparent web view
The video is always part of the app window, never a separate window. mpv draws into a native surface placed behind the web view. The web view's background is transparent while the player screen is open, so the app's controls draw on top. How mpv reaches that surface depends on the OS, because mpv's `wid` option only exists on X11 and Windows:

| OS | Surface | Status |
|---|---|---|
| macOS | libmpv **render API** (OpenGL, `vo=libmpv`) into a `CAOpenGLLayer` subclass hosted by an NSView added to wry's parent view *below* the `WKWebView`. Asynchronous layer: `canDraw` asks `mpv_render_context_update` for a new frame; `draw` renders into the layer's current FBO at the viewport size. OpenGL 3.2 core pixel format. | **Spike passed** (2026-11-30, M3 Pro, mpv 0.42): one window, HEVC 10-bit MKV + AC3 5.1 with VideoToolbox, HTML bar on top, pause/seek from the web view, follows resizes. |
| Windows | `wid` = a child HWND below the WebView2 controller. | To test (task 1.1). |
| Linux X11 | `wid` = a child X11 window below the WebKitGTK view. | To test (task 1.1). |
| Linux Wayland | Render API (OpenGL) into a `GtkGLArea` stacked under the WebKitGTK view (GtkOverlay). | To test (task 1.1). |

Spike findings that the implementation must keep:
- On macOS, `wid` is silently ignored and mpv opens its **own window** (seen under the yabai window manager). Never pass `wid` there.
- The render context must exist **before** `loadfile`, or mpv starts with no video output and plays audio only. `mpv_load` waits for the surface to be ready.
- A transparent window on macOS needs Tauri's `macOSPrivateApi` (`transparent: true`). This keeps the app out of the Mac App Store, which is not a distribution target.
- One `INVALID_FRAMEBUFFER_OPERATION` is logged when the first texture is created; playback is unaffected. Look at it again in task 3.1.

Binding: a small private FFI module for the ~12 libmpv functions used (client + render API), linked against the bundled libmpv. The `libmpv2` crate adds a dependency that tracks libmpv's API versions for no gain at this size.
- *Alternatives:* (a) render frames into the web view (canvas/WebGL): copying every frame is slow and loses HDR. (b) a separate `mpv` process: a second window, rejected by the product owner ("integrated in the app, not an outside window"). (c) `tauri-plugin-libmpv` 0.3: it relies on `wid`, so it doesn't embed on macOS or Wayland (its README: macOS untested, Linux embedding not working).

### 2. Thin command surface, no generic "set mpv property"
Commands: `mpv_load(url, start, audio, passthrough, match_rate)`, `mpv_command(pause|play|seek|audio|subtitle)`, `mpv_stop()`, and events `mpv://time`, `mpv://end`, `mpv://error`. Only these are allowed in `capabilities/default.json`. A generic property setter would let the web view change mpv options such as `script` or `input-ipc-server`, which break the narrow-permission guarantee.

### 3. mpv chosen at runtime
The desktop app and the browser run the same `apps/web` build. `MediaPlayer` checks `isDesktop && mpvAvailable()` (a command that returns whether libmpv loaded) and drives mpv under its controls, else the existing `<video>`. `capabilities()` uses the same check, so the server and the player always agree.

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
Passthrough depends on the receiver attached to *this* computer, so `localStorage` holds the settings, not the user's server profile. They form a Playback section of Settings, shown only on desktop. Both are expert options, so they show only when the account's Advanced switch (top of Settings) is on, per AGENTS.md.

## Risks / Trade-offs

- [libmpv inside the web view window misbehaves on one OS (R3)] → the spike comes first; the fallback player covers any OS where it fails, and that OS reports web-view capabilities.
- [Transparent web view + native view z-order differs per OS (WebView2 vs WKWebView vs WebKitGTK)] → macOS validated; Windows and Linux are validated in task 1.1. An OS where embedding fails uses the web view's player (no separate video window).
- [HDR on macOS goes through OpenGL, not Metal] → use `CAOpenGLLayer`'s extended dynamic range (`wantsExtendedDynamicRangeContent`) with a float pixel format; check with an HDR10 file in task 3.1. If it doesn't hold, the app reports no HDR on macOS and the server tone-maps.
- [Bundle size +~30–60 MB for libmpv on macOS/Windows] → accepted for direct play; Linux uses the system `libmpv2`.
- [Display-mode switch blanks the screen for 1–2 s] → only when the user turns matching on; it's Advanced and off by default.
- [libmpv licensing] → bundle an LGPL build (no GPL-only components) so the app's licence obligations stay clear; documented in the desktop README.

## Migration Plan

Nothing to migrate: new settings default to off, and without libmpv the app behaves as today. Rollback = remove the mpv check, and the web player takes over.
