#!/bin/sh
# Fetches Lithium's FFmpeg build for a platform from its release (ffmpeg-<version>) instead of
# building it: the desktop app's sidecars and FFmpeg's licenses, each file checked against the
# SHA-256 pinned in crates/lithium-server/ffmpeg.sha256.
#
# Usage: scripts/ffmpeg/fetch.sh [target triple]   (default: this machine's)
#   GH_TOKEN set: downloads with the GitHub CLI (a private repository); else plain HTTPS.
#   LITHIUM_FFMPEG_DOWNLOADS: another base URL (a mirror).
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
triple=${1:-$(rustc -vV | sed -n 's/^host: //p')}
version=$(sed -n 's/^pub const VERSION: &str = "\(.*\)";/\1/p' "$root/crates/lithium-server/src/tools.rs")
repo=Element-3-Labs/lithium
base=${LITHIUM_FFMPEG_DOWNLOADS:-https://github.com/$repo/releases/download/ffmpeg-$version}
sums="$root/crates/lithium-server/ffmpeg.sha256"
ext=""
case "$triple" in *windows*) ext=".exe" ;; esac
work="$root/target/ffmpeg-fetch/$triple"
mkdir -p "$work"

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

for file in "ffmpeg-$triple$ext.gz" "ffprobe-$triple$ext.gz" "ffmpeg-licenses-$triple.tar.gz"; do
  want=$(grep -v '^#' "$sums" | awk -v f="$file" '$2 == f { print $1 }')
  if [ -z "$want" ]; then
    echo "error: no pinned FFmpeg build for $triple ($file isn't in ffmpeg.sha256): run the lithium-ffmpeg workflow" >&2
    exit 1
  fi
  rm -f "$work/$file"
  if [ -n "${GH_TOKEN:-}" ] && command -v gh >/dev/null && [ -z "${LITHIUM_FFMPEG_DOWNLOADS:-}" ]; then
    gh release download "ffmpeg-$version" --repo "$repo" --pattern "$file" --dir "$work"
  else
    curl -fsSL -o "$work/$file" "$base/$file"
  fi
  got=$(sha256 "$work/$file")
  if [ "$got" != "$want" ]; then
    rm -f "$work/$file"
    echo "error: $file has SHA-256 $got, expected $want" >&2
    exit 1
  fi
done

bin="$root/apps/desktop/src-tauri/binaries"
licenses="$root/apps/desktop/src-tauri/licenses"
mkdir -p "$bin" "$licenses"
for program in ffmpeg ffprobe; do
  gzip -dc "$work/$program-$triple$ext.gz" >"$bin/$program-$triple$ext"
  chmod 755 "$bin/$program-$triple$ext"
done
tar -xzf "$work/ffmpeg-licenses-$triple.tar.gz" -C "$licenses"
# This platform's own too: fetching several platforms in one checkout (the release's server
# archives) mustn't give one platform another's notice.
rm -rf "$licenses-$triple" && mkdir -p "$licenses-$triple"
tar -xzf "$work/ffmpeg-licenses-$triple.tar.gz" -C "$licenses-$triple"
echo "FFmpeg $version for $triple: binaries/ffmpeg-$triple$ext, binaries/ffprobe-$triple$ext, licenses/"
