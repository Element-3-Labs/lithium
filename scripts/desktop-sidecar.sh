#!/bin/sh
# Builds lithium-server in release mode and puts it where Tauri bundles it from:
# apps/desktop/src-tauri/binaries/lithium-server-<target triple>
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
triple=$(rustc -vV | sed -n 's/^host: //p')
cargo build --release -p lithium-server --manifest-path "$root/Cargo.toml"
mkdir -p "$root/apps/desktop/src-tauri/binaries"
ext=""
case "$triple" in *windows*) ext=".exe" ;; esac
cp "$root/target/release/lithium-server$ext" "$root/apps/desktop/src-tauri/binaries/lithium-server-$triple$ext"
echo "sidecar ready: binaries/lithium-server-$triple$ext"
# FFmpeg ships with the app, next to the server: built once (it takes a few minutes).
if [ ! -f "$root/apps/desktop/src-tauri/binaries/ffmpeg-$triple$ext" ] || [ ! -f "$root/apps/desktop/src-tauri/licenses/FFmpeg-NOTICE.txt" ]; then
  "$root/scripts/ffmpeg/build.sh"
fi
echo "FFmpeg ready: binaries/ffmpeg-$triple$ext, binaries/ffprobe-$triple$ext"
