#!/bin/sh
# Builds lithium-server in release mode and puts it where Tauri bundles it from:
# apps/<app>/src-tauri/binaries/lithium-server-<target triple>, with FFmpeg and its licenses.
# <app> is `desktop` (the default) or `server-app`; FFmpeg is built or fetched into the desktop
# app's folders, and copied from there.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
app=${1:-desktop}
case "$app" in desktop | server-app) ;; *) echo "usage: $0 [desktop|server-app]" >&2; exit 2 ;; esac
triple=$(rustc -vV | sed -n 's/^host: //p')
cargo build --release -p lithium-server --manifest-path "$root/Cargo.toml"
desktop="$root/apps/desktop/src-tauri"
target="$root/apps/$app/src-tauri"
mkdir -p "$target/binaries"
ext=""
case "$triple" in *windows*) ext=".exe" ;; esac
cp "$root/target/release/lithium-server$ext" "$target/binaries/lithium-server-$triple$ext"
echo "sidecar ready: apps/$app/src-tauri/binaries/lithium-server-$triple$ext"
# FFmpeg ships with the app, next to the server: built once (it takes a few minutes).
if [ ! -f "$desktop/binaries/ffmpeg-$triple$ext" ] || [ ! -f "$desktop/licenses/FFmpeg-NOTICE.txt" ]; then
  "$root/scripts/ffmpeg/build.sh"
fi
if [ "$app" != desktop ]; then
  cp "$desktop/binaries/ffmpeg-$triple$ext" "$desktop/binaries/ffprobe-$triple$ext" "$target/binaries/"
  mkdir -p "$target/licenses"
  cp "$desktop/licenses/"* "$target/licenses/"
fi
echo "FFmpeg ready: apps/$app/src-tauri/binaries/ffmpeg-$triple$ext, ffprobe-$triple$ext"
