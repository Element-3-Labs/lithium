# Design

## Decisions
- **Where it's found** (`tools::locate`):
  - `current_exe()`'s folder: Tauri puts sidecars next to the app's executable, the server's included;
  - then `<data>/tools/ffmpeg-<version>/`;
  - then the bare name (PATH).

  An explicit setting always wins.
- **Download:** single binaries compressed with gzip (`flate2` is already a dependency), so no archive crate is needed. Each is fetched with `reqwest`, hashed with `sha2`, and written to a `.part` file that is renamed only when the hash matches. The pinned table maps a Rust target triple to `(url, sha256)` for ffmpeg and ffprobe; a platform missing from it gets no download. It happens at startup, before the server's state is built (a server without ffprobe can't scan), with a time limit.
- **The build** (`scripts/ffmpeg/build.sh`):
  - the source is a pinned FFmpeg release tarball, checked by SHA-256;
  - `--disable-gpl --disable-nonfree` (the defaults), stated explicitly; `--enable-videotoolbox --enable-audiotoolbox` on macOS; `--disable-doc`, no libraries from the system except the platform's own frameworks; static libav*;
  - its output: `apps/desktop/src-tauri/binaries/{ffmpeg,ffprobe}-<triple>`, plus `dist/ffmpeg/{ffmpeg,ffprobe}-<triple>.gz` and their SHA-256s, for releases and the pinned table.
- **Bundling:** Tauri's `externalBin` gets `binaries/ffmpeg` and `binaries/ffprobe`; `resources` gets `licenses/` (LGPL-2.1 text and the FFmpeg notice). `desktop-sidecar.sh` builds FFmpeg when its sidecars are missing.

## Risks / Trade-offs
- **No x264 or x265:** machines without a hardware encoder convert with FFmpeg's native encoders only; anyone who wants x264 configures their own FFmpeg.
- **Startup download:** a first start without a network has no FFmpeg; the next start tries again.
