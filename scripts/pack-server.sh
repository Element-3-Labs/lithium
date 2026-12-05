#!/bin/sh
# Packs the server archive of a release: lithium-server-<version>-<triple>.tar.gz (.zip on
# Windows) with the server, Lithium's FFmpeg, the web UI and the licenses, then uploads it to
# release v<version> when GH_TOKEN is set (in CI). Expects the server built (the desktop's sidecar
# or target/release), FFmpeg fetched (scripts/ffmpeg/fetch.sh) and the web UI built.
#
# Usage: scripts/pack-server.sh <version> <target triple>
set -eu
version=$1
triple=$2
root=$(cd "$(dirname "$0")/.." && pwd)
ext=""
case "$triple" in *windows*) ext=".exe" ;; esac
bin="$root/apps/desktop/src-tauri/binaries"
# The server the desktop build already made, else a plain release build.
server="$bin/lithium-server-$triple$ext"
[ -f "$server" ] || server="$root/target/release/lithium-server$ext"

name="lithium-server-$version-$triple"
out="$root/target/pack"
rm -rf "${out:?}/$name"
mkdir -p "$out/$name"
cp "$server" "$out/$name/lithium-server$ext"
cp "$bin/ffmpeg-$triple$ext" "$out/$name/ffmpeg$ext"
cp "$bin/ffprobe-$triple$ext" "$out/$name/ffprobe$ext"
cp -R "$root/apps/web/dist" "$out/$name/web"
cp -R "$root/apps/desktop/src-tauri/licenses" "$out/$name/licenses"
cp "$root/LICENSE" "$root/README.md" "$root/TRADEMARKS.md" "$out/$name/"

cd "$out"
if [ -n "$ext" ]; then
  rm -f "$name.zip"
  7z a -bd "$name.zip" "$name" >/dev/null
  file="$name.zip"
else
  tar -czf "$name.tar.gz" "$name"
  file="$name.tar.gz"
fi
echo "packed: target/pack/$file"
if [ -n "${GH_TOKEN:-}" ]; then
  gh release upload "v$version" "$file" --clobber
fi
