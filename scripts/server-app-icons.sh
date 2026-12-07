#!/bin/sh
# The Lithium Server app's icons: the desktop app's mark on a rounded charcoal square (Apple's
# shape: 824 px on a 1024 px transparent canvas), raised, over the word SERVER in amber, spaced
# out. Needs ImageMagick 7 (`magick`), assets/lithium-mark.png (scripts/icons.sh) and macOS's
# system font. Rerun after changing the logo, then rebuild the app.
set -eu
cd "$(dirname "$0")/.."

MARK=assets/lithium-mark.png
BG='#141518'      # the UI's charcoal (DESIGN.md)
ACCENT='#e5a00d'  # marquee amber
OUT=apps/server-app/src-tauri/icons
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# The rounded icon: 824 px square, corners at 22 %; the mark at 540 px, 60 px above centre; the
# word 92 pt, 22 px between letters, 92 px above the bottom edge.
FONT=/System/Library/Fonts/SFNS.ttf
magick -size 824x824 xc:none -fill "$BG" -draw "roundrectangle 0,0 823,823 181,181" \
  \( "$MARK" -resize 540x540 \) -gravity center -geometry +0-60 -composite \
  -font "$FONT" -pointsize 92 -kerning 22 -fill "$ACCENT" -gravity south -annotate +0+92 'SERVER' \
  -background none -gravity center -extent 1024x1024 "$TMP/server-app.png"

pnpm --filter server-app exec tauri icon "$TMP/server-app.png" -o "$TMP/icons" >/dev/null
for f in 32x32.png 128x128.png 128x128@2x.png icon.icns icon.ico icon.png; do cp "$TMP/icons/$f" "$OUT/"; done
echo "Server app icons written to $OUT."
