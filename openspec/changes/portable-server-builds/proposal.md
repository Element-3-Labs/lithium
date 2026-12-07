## Why
The server archives didn't run everywhere they claimed to:
- **Linux:** built on Ubuntu 22.04, so they needed glibc 2.35 (no Ubuntu 20.04, Ubuntu 20.04, RHEL 8 or most NAS systems). Lithium's FFmpeg also needed the build machine's `libz`, `libstdc++` and a Debian-named `libbz2.so.1.0`, which RHEL-family systems name differently.
- **Windows:** the programs needed the Visual C++ Redistributable.
- **macOS:** the archives' programs weren't signed, so macOS refused to open them after a browser download.

There was also no build for 32-bit Arm (older Raspberry Pis) or Windows on Arm, and no Docker image, which many people want on a NAS or home server.

## What Changes
- **Linux:** Lithium's FFmpeg and the server are built on an old glibc: the manylinux_2_28 images for x64 and arm64, and Ubuntu 20.04 cross-compilers for armv7. zlib, bzip2 and the C++ runtime are linked in. The programs need glibc 2.28 (2.31 on armv7) and nothing else, and the builds check that.
- **New archives:** `armv7-unknown-linux-gnueabihf` and `aarch64-pc-windows-msvc`. Lithium's FFmpeg is also built for both.
- **Windows:** the programs carry their C runtime (`crt-static`).
- **macOS:** the archives' programs are signed and notarized (`scripts/macos-sign.sh`).
- **Docker:** an image `ghcr.io/element-3-labs/lithium` for `linux/amd64`, `linux/arm64` and `linux/arm/v7`, made from the Linux archives. Each version gets its own tag, and publishing a release tags it `latest`.
- **FFmpeg:** its builds are a new release, `ffmpeg-9.1-2`, so servers already out keep downloading the files they pinned. The lithium-ffmpeg workflow can also run without publishing.
- **Website:** the docs and download links know the new archives, the requirements and Docker.

## Capabilities
### New Capabilities
- `server-distribution`: which server builds Lithium publishes and what each needs to run.

## Impact
- **Scripts:** `scripts/ffmpeg/build.sh`, `scripts/pack-server.sh`, and the new `scripts/check-linux-binary.sh` and `scripts/macos-sign.sh`.
- **Server and config:** `crates/lithium-server/src/tools.rs` and `ffmpeg.sha256` (emptied until the lithium-ffmpeg workflow pins the new release), and `.cargo/config.toml`.
- **Workflows:** lithium-ffmpeg, lithium-release and lithium-production.
- **Docker:** `docker/`.
- **Website and docs:** `apps/site` (docs, release asset names) and `docs/RELEASING.md`.
- **Before the next release:** run lithium-ffmpeg once, so its builds exist and are pinned.
