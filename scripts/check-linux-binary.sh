#!/bin/sh
# Checks that a Linux program needs nothing from the system but glibc (and GCC's unwinder, which
# every glibc system has), and says the newest glibc it needs.
#
# Usage: scripts/check-linux-binary.sh <program> [cross toolchain prefix, e.g. arm-linux-gnueabihf-]
set -eu
program=$1
cross=${2:-}
extra=$(${cross}readelf -d "$program" | sed -n 's/.*(NEEDED).*\[\(.*\)\]/\1/p' | grep -vE '^(libc|libm|libpthread|libdl|librt|libgcc_s|ld-linux[^.]*)\.so' || true)
if [ -n "$extra" ]; then
  echo "error: $(basename "$program") needs libraries beyond glibc: $extra" >&2
  exit 1
fi
echo "$(basename "$program") needs glibc $(${cross}readelf -V "$program" | grep -o 'GLIBC_[0-9.]*' | sed 's/GLIBC_//' | sort -uV | tail -1) or later"
