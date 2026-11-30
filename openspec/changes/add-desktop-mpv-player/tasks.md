# Tasks

## 1. Spike: libmpv in the Tauri window (R3)

- [ ] 1.1 In a throwaway branch, load libmpv in the desktop shell and play a local HEVC MKV into a native view under a transparent web view with a button drawn on top, on macOS, Windows and Linux (X11 + Wayland). Also check whether a maintained Tauri mpv plugin does the same. Verify: screenshots/notes per OS. Progress: macOS passed (2026-11-30, see design.md); Windows and Linux pending.
  - macOS: done (see design.md Decision 1). Windows, Linux X11 and Wayland still to test.
- [ ] 1.2 Record the outcome in design.md (Decision 1: own binding vs plugin, z-order approach per OS, any OS that falls back). Verify: design.md updated and committed.
  - macOS recorded; Windows/Linux rows pending 1.1.

## 2. Native player in the desktop shell

- [ ] 2.1 Add the libmpv binding and the commands `mpv_available`, `mpv_load`, `mpv_command`, `mpv_stop` with `mpv://time|end|error` events; `hwdec=auto-safe`; only these commands allowed in `capabilities/default.json`. Verify: `cargo clippy -- -D warnings` and a Rust test that rejects an unknown `mpv_command` action.
- [ ] 2.2 Bundle libmpv: LGPL dylib in the macOS app, DLL in the Windows MSI, `libmpv2` as a deb dependency; `mpv_available` returns false when loading fails. Verify: `tauri build` on each OS, and the app starts with libmpv removed.
- [ ] 2.3 Document libmpv, its licence and the Linux dependency in `apps/desktop/README.md`. Verify: README section present.

## 3. Client player and capabilities

- [ ] 3.1 In `apps/web/src/components/MediaPlayer.tsx`, hand the session to mpv when `isDesktop` and `mpv_available` (the way `playNative` hands it to ExoPlayer on Android): make the web view transparent while it plays, add external VTT subtitles, stop on close. Verify: play/pause/seek/audio/subtitle/back work with keyboard only in `tauri dev`.
- [ ] 3.2 `apps/web/src/lib/capabilities.ts` returns the mpv set (HDR from `matchMedia('(dynamic-range: high)')`) when mpv is available, else the probe. Verify: unit test for both branches, and an HEVC MKV DTS file gets `direct` (server log shows no transcode session).
- [ ] 3.3 Run `/impeccable audit` and `/impeccable polish` on the player overlay over mpv. Verify: findings fixed or noted.

## 4. Playback settings and audio passthrough

- [ ] 4.1 Add the desktop Playback settings to `apps/web` (a section of Settings, shown when `isDesktop`): "Audio passthrough" and "Match refresh rate", shown only when the account's Advanced switch is on, off by default and saved in `localStorage`. Verify: unit test for defaults and save; D-pad-only navigation works.
- [ ] 4.2 Pass `passthrough` to `mpv_load` and set `audio-spdif=ac3,eac3,dts,dts-hd,truehd` when it's on. Verify: Rust test for the option string; manual check with a receiver or with mpv's `audio-codec-name`/`audio-out-params` showing `spdif`.

## 5. Refresh-rate matching

- [ ] 5.1 Pure mode-picking function (same resolution; exact rate ±0.01 Hz, else lowest integer multiple, else none). Verify: unit tests for 23.976, 25, 29.97, 59.94 and no-match.
- [ ] 5.2 OS switching: macOS (CoreGraphics), Windows (`ChangeDisplaySettingsExW`), Linux X11 (XRandR via `x11rb`), skipped on Wayland. Save the previous mode and restore it on `mpv_stop`, window close and app exit. Verify: manual test per OS, including quitting mid-playback.
- [ ] 5.3 Pass `match_rate` from the setting to `mpv_load`. Verify: a 23.976 fps file switches the display and returns to the previous mode on Back.

## 6. Wrap-up

- [ ] 6.1 Run `cargo fmt --check && cargo clippy -- -D warnings && cargo test` (server and desktop) and `pnpm lint && pnpm typecheck && pnpm test`. Verify: all pass.
