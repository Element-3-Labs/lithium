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
# The server the desktop build already made, else a release build for that target (a cross
# build), else a plain release build.
server="$bin/lithium-server-$triple$ext"
[ -f "$server" ] || server="$root/target/$triple/release/lithium-server$ext"
[ -f "$server" ] || server="$root/target/release/lithium-server$ext"

name="lithium-server-$version-$triple"
out="$root/target/pack"
rm -rf "${out:?}/$name"
mkdir -p "$out/$name"
cp "$server" "$out/$name/lithium-server$ext"
cp "$bin/ffmpeg-$triple$ext" "$out/$name/ffmpeg$ext"
cp "$bin/ffprobe-$triple$ext" "$out/$name/ffprobe$ext"
# Files passed between CI jobs lose their executable bit.
chmod +x "$out/$name/lithium-server$ext" "$out/$name/ffmpeg$ext" "$out/$name/ffprobe$ext"
cp -R "$root/apps/web/dist" "$out/$name/web"
# This platform's licenses when FFmpeg was fetched for several (scripts/ffmpeg/fetch.sh).
licenses="$root/apps/desktop/src-tauri/licenses-$triple"
[ -d "$licenses" ] || licenses="$root/apps/desktop/src-tauri/licenses"
cp -R "$licenses" "$out/$name/licenses"
cp "$root/LICENSE" "$root/README.md" "$root/TRADEMARKS.md" "$out/$name/"

cd "$out"
if [ -n "$ext" ]; then
  rm -f "$name.zip"
  # Windows on Arm's runners have no 7-Zip: PowerShell's own zip there.
  if command -v 7z >/dev/null; then 7z a -bd "$name.zip" "$name" >/dev/null
  else powershell -NoProfile -Command "Compress-Archive -Path '$name' -DestinationPath '$name.zip'"; fi
  file="$name.zip"
else
  tar -czf "$name.tar.gz" "$name"
  file="$name.tar.gz"
fi
echo "packed: target/pack/$file"
# Uploaded where the GitHub CLI is (not in the Linux build containers: their archives go up later).
if [ -n "${GH_TOKEN:-}" ] && command -v gh >/dev/null; then
  gh release upload "v$version" "$file" --clobber
fi
