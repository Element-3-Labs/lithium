#!/bin/sh
# Builds the LG TV app: the web UI's file build + this shell, packaged with webOS CLI (ares-package) when present.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pnpm --filter web build:file
rm -rf "$here/build" && mkdir -p "$here/build"
cp -R "$here/../web/dist-file/." "$here/build/"
cp "$here/appinfo.json" "$here/icon-80.png" "$here/icon-130.png" "$here/splash.png" "$here/shell.js" "$here/build/"
# The shell runs first; the UI is a classic deferred script (module scripts can't load from files).
sed -i.bak -e 's#<script type="module" crossorigin src=#<script src="shell.js"></script><script defer src=#' "$here/build/index.html" && rm "$here/build/index.html.bak"
if command -v ares-package >/dev/null 2>&1; then
  ares-package --outdir "$here" "$here/build"
else
  echo "The webOS CLI isn't installed: $here/build is ready to package (ares-package build)."
fi
