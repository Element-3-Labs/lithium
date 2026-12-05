#!/bin/sh
# Builds Lithium's FFmpeg (ffmpeg and ffprobe) for this machine: an LGPL build (no GPL or
# non-free parts, so it ships with Lithium), static, with nothing from the system but the
# platform's own frameworks and libraries.
#
#   - macOS: VideoToolbox (hardware H.264/HEVC) and AudioToolbox.
#   - Linux and Windows: NVENC when nv-codec-headers are installed (it loads NVIDIA's driver only
#     when there is one, so the build runs anywhere).
#   - Everywhere: OpenH264 (software H.264, BSD) and libwebp (posters as WebP, BSD), built from
#     pinned sources; FFmpeg's own AAC, FLAC and Opus encoders and its PQ → SDR scaler.
#
# Outputs:
#   apps/desktop/src-tauri/binaries/{ffmpeg,ffprobe}-<target triple>  (the desktop app's sidecars)
#   apps/desktop/src-tauri/licenses/                                   (FFmpeg's license and notice)
#   dist/ffmpeg/{ffmpeg,ffprobe}-<target triple>.gz, ffmpeg-licenses-<target triple>.tar.gz
#   and SHA256SUMS-<target triple>                                      (what releases carry, and
#                                                                       what the server downloads)
#
# Usage: scripts/ffmpeg/build.sh   (FFMPEG_WORK=<dir> to build elsewhere than target/ffmpeg)
set -eu

FFMPEG_VERSION=9.1
# Checked against FFmpeg's release signature (key FCF9 86EA 15E6 E293 A564 4F10 B432 2F04 D676 58D8).
FFMPEG_SHA256=1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433
WEBP_VERSION=1.6.0
WEBP_SHA256=e4ab7009bf0629fd11982d4c2aa83964cf244cffba7347ecd39019a9e38c4564
OPENH264_VERSION=2.7.0
OPENH264_SHA256=5178775c8b440073e70920e97d195efff721c0e56d0a78cc82c919e95d54924d

root=$(cd "$(dirname "$0")/../.." && pwd)
work=${FFMPEG_WORK:-$root/target/ffmpeg}
triple=$(rustc -vV | sed -n 's/^host: //p')
prefix="$work/prefix-$triple"
jobs=$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)
ext=""
case "$triple" in *windows*) ext=".exe" ;; esac
# The oldest macOS Lithium supports (tauri.conf.json's minimumSystemVersion): FFmpeg and its
# libraries must run there too.
case "$triple" in *apple-darwin) export MACOSX_DEPLOYMENT_TARGET="${MACOSX_DEPLOYMENT_TARGET:-12.0}" ;; esac
mkdir -p "$work" "$prefix"
# FFmpeg records its configure flags in the binary (`ffmpeg -version`): they name the libraries'
# folder through a fixed link, so a shipped build doesn't carry the builder's home folder.
link="/tmp/lithium-ffmpeg-$triple"
rm -f "$link"
ln -s "$prefix" "$link"

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

# fetch <url> <file> <sha256>: downloads once, and refuses a file that isn't the pinned one.
fetch() {
  [ -f "$work/$2" ] || curl -fsSL -o "$work/$2.part" "$1" && { [ -f "$work/$2" ] || mv "$work/$2.part" "$work/$2"; }
  got=$(sha256 "$work/$2")
  if [ "$got" != "$3" ]; then
    rm -f "$work/$2"
    echo "error: $2 has SHA-256 $got, expected $3" >&2
    exit 1
  fi
}

# unpack <archive> <dir>: a clean source tree.
unpack() {
  rm -rf "${work:?}/$2"
  mkdir -p "$work/$2"
  tar -xf "$work/$1" -C "$work/$2" --strip-components 1
}

fetch "https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VERSION.tar.xz" "ffmpeg-$FFMPEG_VERSION.tar.xz" "$FFMPEG_SHA256"
fetch "https://storage.googleapis.com/downloads.webmproject.org/releases/webp/libwebp-$WEBP_VERSION.tar.gz" "libwebp-$WEBP_VERSION.tar.gz" "$WEBP_SHA256"
fetch "https://github.com/cisco/openh264/archive/refs/tags/v$OPENH264_VERSION.tar.gz" "openh264-$OPENH264_VERSION.tar.gz" "$OPENH264_SHA256"

echo "• libwebp $WEBP_VERSION"
unpack "libwebp-$WEBP_VERSION.tar.gz" libwebp
cmake -S "$work/libwebp" -B "$work/libwebp/build" -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$link" \
  -DBUILD_SHARED_LIBS=OFF -DWEBP_BUILD_ANIM_UTILS=OFF -DWEBP_BUILD_CWEBP=OFF -DWEBP_BUILD_DWEBP=OFF \
  -DWEBP_BUILD_GIF2WEBP=OFF -DWEBP_BUILD_IMG2WEBP=OFF -DWEBP_BUILD_VWEBP=OFF -DWEBP_BUILD_WEBPINFO=OFF \
  -DWEBP_BUILD_WEBPMUX=OFF -DWEBP_BUILD_EXTRAS=OFF -DCMAKE_POSITION_INDEPENDENT_CODE=ON >/dev/null
cmake --build "$work/libwebp/build" -j "$jobs" >/dev/null
cmake --install "$work/libwebp/build" >/dev/null

echo "• OpenH264 $OPENH264_VERSION"
unpack "openh264-$OPENH264_VERSION.tar.gz" openh264
case "$triple" in
  aarch64-apple-darwin) h264_arch="ARCH=arm64" ;;
  x86_64-apple-darwin) h264_arch="ARCH=x86_64" ;;
  *windows*) h264_arch="OS=mingw_nt" ;;
  *) h264_arch="" ;;
esac
# shellcheck disable=SC2086 # h264_arch is one word or none
make -C "$work/openh264" -j "$jobs" $h264_arch PREFIX="$link" install-static >/dev/null

echo "• FFmpeg $FFMPEG_VERSION"
unpack "ffmpeg-$FFMPEG_VERSION.tar.xz" ffmpeg
# No autodetection: only what's listed here goes in, so the build is the same on every machine
# and can't pick up a GPL library by accident.
flags="--disable-autodetect --disable-doc --disable-debug --disable-ffplay --enable-static --disable-shared
  --enable-libwebp --enable-libopenh264 --enable-zlib"
case "$triple" in
  # macOS keeps iconv in its own libiconv, which configure doesn't add by itself.
  *apple-darwin) flags="$flags --enable-videotoolbox --enable-audiotoolbox --enable-iconv --enable-bzlib --extra-libs=-liconv" ;;
  *linux*)
    flags="$flags --enable-iconv --enable-bzlib"
    if pkg-config --exists ffnvcodec; then flags="$flags --enable-ffnvcodec --enable-nvenc --enable-nvdec"; fi
    ;;
  # Windows (MSYS2's MinGW shell): Direct3D 11 decoding; NVENC when its headers are there.
  *windows*)
    # Static: no MinGW runtime DLLs to ship beside it.
    flags="$flags --enable-d3d11va --enable-dxva2 --extra-ldflags=-static"
    if pkg-config --exists ffnvcodec; then flags="$flags --enable-ffnvcodec --enable-nvenc --enable-nvdec"; fi
    ;;
esac
(
  cd "$work/ffmpeg"
  # shellcheck disable=SC2086 # flags is a list of words
  PKG_CONFIG_PATH="$link/lib/pkgconfig" ./configure --prefix="$link" --pkg-config-flags=--static \
    --extra-cflags="-I$link/include" --extra-ldflags="-L$link/lib" $flags >/dev/null
  # Windows names its targets with their .exe.
  make -j "$jobs" "ffmpeg$ext" "ffprobe$ext" >/dev/null
)

ffmpeg="$work/ffmpeg/ffmpeg$ext"
ffprobe="$work/ffmpeg/ffprobe$ext"
# Checks: LGPL, and no library from the build machine linked in.
if "$ffmpeg" -hide_banner -version | grep -qE -- '--enable-(gpl|nonfree|version3)'; then
  echo "error: this build isn't LGPL-2.1" >&2
  exit 1
fi
"$ffmpeg" -hide_banner -L | grep -q 'GNU Lesser General Public' || { echo "error: ffmpeg -L doesn't say LGPL" >&2; exit 1; }
case "$triple" in
  *apple-darwin)
    if otool -L "$ffmpeg" "$ffprobe" | tail -n +2 | grep -vE '^\S|/usr/lib/|/System/Library/' | grep -q .; then
      echo "error: linked to libraries outside the system:" >&2
      otool -L "$ffmpeg" >&2
      exit 1
    fi
    ;;
esac
for encoder in libopenh264 libwebp aac flac; do
  "$ffmpeg" -hide_banner -encoders | grep -qE " $encoder " || { echo "error: no $encoder encoder" >&2; exit 1; }
done

# The desktop app's sidecars.
bin="$root/apps/desktop/src-tauri/binaries"
mkdir -p "$bin"
cp "$ffmpeg" "$bin/ffmpeg-$triple$ext"
cp "$ffprobe" "$bin/ffprobe-$triple$ext"

# Licenses and the notice the LGPL asks for: what it is, how it was built, where its source is.
licenses="$root/apps/desktop/src-tauri/licenses"
mkdir -p "$licenses"
cp "$work/ffmpeg/COPYING.LGPLv2.1" "$licenses/FFmpeg-LGPL-2.1.txt"
cp "$work/libwebp/COPYING" "$licenses/libwebp-BSD.txt"
cp "$work/openh264/LICENSE" "$licenses/OpenH264-BSD.txt"
{
  echo "Lithium ships FFmpeg $FFMPEG_VERSION (ffmpeg and ffprobe), run as separate programs."
  echo "FFmpeg is licensed under the GNU Lesser General Public License, version 2.1 or later"
  echo "(FFmpeg-LGPL-2.1.txt). You may replace it with your own build: point Lithium's server at it"
  echo "with --ffmpeg and --ffprobe (or LITHIUM_FFMPEG and LITHIUM_FFPROBE)."
  echo
  echo "Source: https://ffmpeg.org/releases/ffmpeg-$FFMPEG_VERSION.tar.xz (SHA-256 $FFMPEG_SHA256)"
  echo "Built by scripts/ffmpeg/build.sh in Lithium's source, with:"
  echo "  $(echo "$flags" | tr -s ' \n' ' ')"
  echo
  echo "It includes libwebp $WEBP_VERSION (BSD, libwebp-BSD.txt) and OpenH264 $OPENH264_VERSION"
  echo "(BSD, OpenH264-BSD.txt), built from their release sources:"
  echo "  https://storage.googleapis.com/downloads.webmproject.org/releases/webp/libwebp-$WEBP_VERSION.tar.gz"
  echo "  https://github.com/cisco/openh264/archive/refs/tags/v$OPENH264_VERSION.tar.gz"
} >"$licenses/FFmpeg-NOTICE.txt"

# What releases carry: one gzip file per program, and their SHA-256s for the server's pinned table.
dist="$root/dist/ffmpeg"
mkdir -p "$dist"
for program in ffmpeg ffprobe; do
  gzip -9 -n -c "$work/ffmpeg/$program$ext" >"$dist/$program-$triple$ext.gz"
done
# The licenses and notice, for builds that fetch FFmpeg rather than build it (scripts/ffmpeg/fetch.sh).
tar -czf "$dist/ffmpeg-licenses-$triple.tar.gz" -C "$licenses" .
# This platform's lines; CI joins every platform's into the release's SHA256SUMS, which is
# committed as crates/lithium-server/ffmpeg.sha256.
(cd "$dist" && for f in "ffmpeg-$triple$ext.gz" "ffprobe-$triple$ext.gz" "ffmpeg-licenses-$triple.tar.gz"; do echo "$(sha256 "$f")  $f"; done) >"$dist/SHA256SUMS-$triple"

echo "FFmpeg $FFMPEG_VERSION ready for $triple:"
"$ffmpeg" -hide_banner -version | head -1
ls -lh "$bin/ffmpeg-$triple$ext" "$bin/ffprobe-$triple$ext"
cat "$dist/SHA256SUMS-$triple"
