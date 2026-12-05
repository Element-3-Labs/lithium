# Design

## Decisions
- **FFmpeg pins:** `crates/lithium-server/ffmpeg.sha256` (`<sha256>  <file>.gz` lines), included by `tools.rs` at compile time and checked by `scripts/ffmpeg/fetch.sh`. Updating FFmpeg:
  1. run the lithium-ffmpeg workflow;
  2. commit its `SHA256SUMS` as that file.
- **FFmpeg CI** (`lithium-ffmpeg.yml`, run by hand): `scripts/ffmpeg/build.sh` on each runner:
  - macOS arm64 and Intel, Linux x64 and arm64 (with the VAAPI and NVENC headers);
  - Windows x64 under MSYS2.

  The assets: `.gz` binaries, `ffmpeg-licenses-<triple>.tar.gz` and `SHA256SUMS`, in release `ffmpeg-<version>`.
- **Release CI** (`lithium-release.yml`, tags `v*`):
  - per platform, it builds the web UI and the server (`desktop-sidecar.sh`), fetches FFmpeg (`fetch.sh`), then runs `tauri-action` (updater artifacts, signing from secrets);
  - a server job packs `lithium-server`, `ffmpeg`, `ffprobe`, `web/` and `licenses/` per platform.
- **Updater:** `tauri-plugin-updater` with Lithium's minisign public key in `tauri.conf.json`, and `latest.json` from the latest GitHub release as its endpoint.
  - Rust checks at start and emits `update-available {version, notes}`.
  - The web UI shows a toast; its "Install and restart" calls `install_update`, which downloads, verifies, installs and restarts.
  - The private key never enters the repo: a CI secret, with its copy kept by the maintainer.
- **The server's UI folder:** without `--ui-dir`, the server uses `<exe dir>/web` when it holds an `index.html`.
- **Deployment target:** `MACOSX_DEPLOYMENT_TARGET=12.0` for the FFmpeg build and in CI; `bundle.macOS.minimumSystemVersion = "12.0"`.
