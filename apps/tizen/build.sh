#!/bin/sh
# Builds the Samsung TV app: the web UI's file build + this shell, packaged with Tizen Studio's CLI when present.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pnpm --filter web build:file
rm -rf "$here/build" && mkdir -p "$here/build"
cp -R "$here/../web/dist-file/." "$here/build/"
cp "$here/config.xml" "$here/icon.png" "$here/shell.js" "$here/build/"
# The shell runs first; the UI is a classic deferred script (module scripts can't load from files).
sed -i.bak -e 's#<script type="module" crossorigin src=#<script src="shell.js"></script><script defer src=#' "$here/build/index.html" && rm "$here/build/index.html.bak"
if command -v tizen >/dev/null 2>&1; then
  tizen package -t wgt -s "${TIZEN_PROFILE:-lithium}" -- "$here/build"
else
  echo "Tizen Studio's CLI isn't installed: $here/build is ready to package (tizen package -t wgt -- build)."
fi
