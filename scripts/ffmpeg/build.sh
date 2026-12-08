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
#   - Linux: built on an old glibc (the manylinux_2_28 image; Ubuntu 20.04 for 32-bit ARM) with zlib,
#     bzip2 and the C++ runtime inside, so it needs nothing but glibc 2.28 or later (2.31 on ARM).
#
# Outputs:
#   apps/desktop/src-tauri/binaries/{ffmpeg,ffprobe}-<target triple>  (the desktop app's sidecars)
#   apps/desktop/src-tauri/licenses/                                   (FFmpeg's license and notice)
#   dist/ffmpeg/{ffmpeg,ffprobe}-<target triple>.gz, ffmpeg-licenses-<target triple>.tar.gz
#   and SHA256SUMS-<target triple>                                      (what releases carry, and
#                                                                       what the server downloads)
#
# Usage: scripts/ffmpeg/build.sh   (FFMPEG_WORK=<dir> to build elsewhere than target/ffmpeg)
#   FFMPEG_TARGET=<triple>: the platform to build for (default: this machine's, from rustc).
#   FFMPEG_CROSS=<prefix>: a cross toolchain's prefix, e.g. arm-linux-gnueabihf-.
#   FFMPEG_RUN=<command>: how to run the built programs for the checks, e.g. qemu-arm -L <sysroot>.
set -eu

FFMPEG_VERSION=9.1
# Checked against FFmpeg's release signature (key FCF9 86EA 15E6 E293 A564 4F10 B432 2F04 D676 58D8).
FFMPEG_SHA256=1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433
WEBP_VERSION=1.6.0
WEBP_SHA256=e4ab7009bf0629fd11982d4c2aa83964cf244cffba7347ecd39019a9e38c4564
OPENH264_VERSION=2.7.0
OPENH264_SHA256=5178775c8b440073e70920e97d195efff721c0e56d0a78cc82c919e95d54924d
# Linux only: linked in, so the programs don't depend on the system's copies (named differently
# from one distribution to the next).
ZLIB_VERSION=1.3.1
ZLIB_SHA256=9a93b2b7dfdac77ceba5a558a580e74667dd6fede4585b91eefb60f03b72df23
BZIP2_VERSION=1.0.8
BZIP2_SHA256=ab5a03176ee106d3f0fa90e381da478ddae405918153cca248e682cd0c4a2269

root=$(cd "$(dirname "$0")/../.." && pwd)
work=${FFMPEG_WORK:-$root/target/ffmpeg}
triple=${FFMPEG_TARGET:-$(rustc -vV | sed -n 's/^host: //p')}
cross=${FFMPEG_CROSS:-}
run=${FFMPEG_RUN:-}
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

# A cross build names its compilers (cmake, make) and the platform it builds for (FFmpeg).
cmake_cross=""
make_cross=""
ffmpeg_cross=""
if [ -n "$cross" ]; then
  case "$triple" in
    armv7*) cpu=arm ;;
    aarch64*) cpu=aarch64 ;;
    *) echo "error: no cross build for $triple" >&2; exit 1 ;;
  esac
  cmake_cross="-DCMAKE_SYSTEM_NAME=Linux -DCMAKE_SYSTEM_PROCESSOR=$cpu -DCMAKE_C_COMPILER=${cross}gcc"
  make_cross="CC=${cross}gcc CXX=${cross}g++ AR=${cross}ar"
  # pkg-config only reads our own libraries' files (PKG_CONFIG_PATH): the plain one does.
  ffmpeg_cross="--enable-cross-compile --cross-prefix=$cross --arch=$cpu --target-os=linux --pkg-config=pkg-config"
fi
# Windows on Arm builds with clang throughout: the runner's PATH also has an x86_64 gcc.
case "$triple" in aarch64-pc-windows*) cmake_cross="-DCMAKE_C_COMPILER=clang" ;; esac

case "$triple" in
  *linux*)
    fetch "https://zlib.net/fossils/zlib-$ZLIB_VERSION.tar.gz" "zlib-$ZLIB_VERSION.tar.gz" "$ZLIB_SHA256"
    fetch "https://sourceware.org/pub/bzip2/bzip2-$BZIP2_VERSION.tar.gz" "bzip2-$BZIP2_VERSION.tar.gz" "$BZIP2_SHA256"
    echo "• zlib $ZLIB_VERSION"
    unpack "zlib-$ZLIB_VERSION.tar.gz" zlib
    (cd "$work/zlib" && CC="${cross}gcc" AR="${cross}ar" RANLIB="${cross}ranlib" CFLAGS="-O2 -fPIC" ./configure --static --prefix="$link" >/dev/null && make -j "$jobs" install >/dev/null)
    echo "• bzip2 $BZIP2_VERSION"
    unpack "bzip2-$BZIP2_VERSION.tar.gz" bzip2
    make -C "$work/bzip2" -j "$jobs" CC="${cross}gcc" AR="${cross}ar" RANLIB="${cross}ranlib" CFLAGS="-O2 -fPIC -D_FILE_OFFSET_BITS=64" libbz2.a >/dev/null
    mkdir -p "$link/lib" "$link/include"
    cp "$work/bzip2/libbz2.a" "$link/lib/"
    cp "$work/bzip2/bzlib.h" "$link/include/"
    ;;
esac

echo "• libwebp $WEBP_VERSION"
unpack "libwebp-$WEBP_VERSION.tar.gz" libwebp
cmake -S "$work/libwebp" -B "$work/libwebp/build" -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$link" -DCMAKE_INSTALL_LIBDIR=lib \
  -DBUILD_SHARED_LIBS=OFF -DWEBP_BUILD_ANIM_UTILS=OFF -DWEBP_BUILD_CWEBP=OFF -DWEBP_BUILD_DWEBP=OFF \
  -DWEBP_BUILD_GIF2WEBP=OFF -DWEBP_BUILD_IMG2WEBP=OFF -DWEBP_BUILD_VWEBP=OFF -DWEBP_BUILD_WEBPINFO=OFF \
  -DWEBP_BUILD_WEBPMUX=OFF -DWEBP_BUILD_EXTRAS=OFF -DCMAKE_POSITION_INDEPENDENT_CODE=ON $cmake_cross >/dev/null
cmake --build "$work/libwebp/build" -j "$jobs" >/dev/null
cmake --install "$work/libwebp/build" >/dev/null

echo "• OpenH264 $OPENH264_VERSION"
unpack "openh264-$OPENH264_VERSION.tar.gz" openh264
case "$triple" in
  aarch64-apple-darwin) h264_arch="ARCH=arm64" ;;
  x86_64-apple-darwin) h264_arch="ARCH=x86_64" ;;
  # Windows on Arm (MSYS2's CLANGARM64): without OpenH264's assembly, which its MinGW build lacks there.
  aarch64-pc-windows*) h264_arch="OS=mingw_nt ARCH=arm64 CC=clang CXX=clang++ USE_ASM=No" ;;
  *windows*) h264_arch="OS=mingw_nt" ;;
  armv7*) h264_arch="ARCH=arm" ;;
  *) h264_arch="" ;;
esac
# shellcheck disable=SC2086 # h264_arch and make_cross are lists of words, or none
make -C "$work/openh264" -j "$jobs" $h264_arch $make_cross PREFIX="$link" install-static >/dev/null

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
    # The C++ runtime (OpenH264's) and GCC's inside: only glibc is left to the system.
    flags="$flags --enable-iconv --enable-bzlib --extra-ldflags=-static-libgcc"
    sed -i 's/-lstdc++/-l:libstdc++.a/' "$link/lib/pkgconfig/openh264.pc"
    if pkg-config --exists ffnvcodec; then flags="$flags --enable-ffnvcodec --enable-nvenc --enable-nvdec"; fi
    ;;
  # Windows (MSYS2's MinGW shell): Direct3D 11 decoding; NVENC when its headers are there.
  *windows*)
    # Static: no MinGW runtime DLLs to ship beside it.
    flags="$flags --enable-d3d11va --enable-dxva2 --extra-ldflags=-static"
    if pkg-config --exists ffnvcodec; then flags="$flags --enable-ffnvcodec --enable-nvenc --enable-nvdec"; fi
    # Windows on Arm: clang, as for OpenH264 and libwebp.
    case "$triple" in aarch64*) flags="$flags --cc=clang --cxx=clang++" ;; esac
    ;;
esac
(
  cd "$work/ffmpeg"
  # shellcheck disable=SC2086 # flags is a list of words
  PKG_CONFIG_PATH="$link/lib/pkgconfig${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}" ./configure --prefix="$link" --pkg-config-flags=--static \
    --extra-cflags="-I$link/include" --extra-ldflags="-L$link/lib" $ffmpeg_cross $flags >/dev/null \
    || { echo "error: FFmpeg's configure failed; the end of its log:" >&2; tail -n 30 ffbuild/config.log >&2; exit 1; }
  # Windows names its targets with their .exe.
  make -j "$jobs" "ffmpeg$ext" "ffprobe$ext" >/dev/null
)

ffmpeg="$work/ffmpeg/ffmpeg$ext"
ffprobe="$work/ffmpeg/ffprobe$ext"
# The checks run the programs: through an emulator for a cross build.
probe() { $run "$ffmpeg" "$@"; }
# Checks: LGPL, and no library from the build machine linked in.
if probe -hide_banner -version | grep -qE -- '--enable-(gpl|nonfree|version3)'; then
  echo "error: this build isn't LGPL-2.1" >&2
  exit 1
fi
probe -hide_banner -L | grep -q 'GNU Lesser General Public' || { echo "error: ffmpeg -L doesn't say LGPL" >&2; exit 1; }
case "$triple" in
  *apple-darwin)
    if otool -L "$ffmpeg" "$ffprobe" | tail -n +2 | grep -vE '^\S|/usr/lib/|/System/Library/' | grep -q .; then
      echo "error: linked to libraries outside the system:" >&2
      otool -L "$ffmpeg" >&2
      exit 1
    fi
    ;;
  *linux*)
    # Only glibc's own libraries, and none of its symbols newer than the build machine's.
    for program in "$ffmpeg" "$ffprobe"; do
      extra=$(${cross}readelf -d "$program" | sed -n 's/.*(NEEDED).*\[\(.*\)\]/\1/p' | grep -vE '^(libc|libm|libpthread|libdl|librt|ld-linux[^.]*)\.so' || true)
      if [ -n "$extra" ]; then
        echo "error: $(basename "$program") needs libraries beyond glibc: $extra" >&2
        exit 1
      fi
    done
    echo "glibc needed: $(${cross}readelf -V "$ffmpeg" | grep -o 'GLIBC_[0-9.]*' | sort -uV | tail -1)"
    ;;
esac
for encoder in libopenh264 libwebp aac flac; do
  probe -hide_banner -encoders | grep -qE " $encoder " || { echo "error: no $encoder encoder" >&2; exit 1; }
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
case "$triple" in
  *linux*)
    cp "$work/zlib/LICENSE" "$licenses/zlib-License.txt"
    cp "$work/bzip2/LICENSE" "$licenses/bzip2-License.txt"
    ;;
esac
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
  case "$triple" in
    *linux*)
      echo
      echo "On Linux it also includes zlib $ZLIB_VERSION (zlib-License.txt) and bzip2 $BZIP2_VERSION"
      echo "(bzip2-License.txt), built from their release sources:"
      echo "  https://zlib.net/fossils/zlib-$ZLIB_VERSION.tar.gz"
      echo "  https://sourceware.org/pub/bzip2/bzip2-$BZIP2_VERSION.tar.gz"
      ;;
  esac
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
probe -hide_banner -version | head -1
ls -lh "$bin/ffmpeg-$triple$ext" "$bin/ffprobe-$triple$ext"
cat "$dist/SHA256SUMS-$triple"
