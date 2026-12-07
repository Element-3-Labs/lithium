#!/bin/sh
# The Lithium Server app's icons: the desktop app's icon (the mark on a rounded charcoal square,
# Apple's shape: 824 px on a 1024 px transparent canvas) with a server badge in its lower-right
# corner, in the accent colour. Needs ImageMagick 7 (`magick`) and assets/lithium-mark.png
# (scripts/icons.sh). Rerun after changing the logo, then rebuild the app.
set -eu
cd "$(dirname "$0")/.."

MARK=assets/lithium-mark.png
BG='#141518'      # the UI's charcoal (DESIGN.md)
ACCENT='#e5a00d'  # marquee amber
ON_ACCENT='#1a1300'
OUT=apps/server-app/src-tauri/icons
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# The rounded icon: 824 px square, corners at 22 %, the mark at 78 %, centred on 1024 px.
magick -size 824x824 xc:none -fill "$BG" -draw "roundrectangle 0,0 823,823 181,181" \
  \( "$MARK" -resize 643x643 \) -gravity center -composite \
  -background none -gravity center -extent 1024x1024 "$TMP/base.png"

# The badge: an amber disc ringed with charcoal, over the square's corner, holding the server
# glyph (Lucide's `server`: two racks, each with its light) drawn at 10 px per unit.
cx=792; cy=792; r=176; ring=196
o=$((cx - 120))   # the glyph's 24-unit box (240 px) centred on the disc
magick "$TMP/base.png" \
  -fill "$BG" -draw "circle $cx,$cy $((cx + ring)),$cy" \
  -fill "$ACCENT" -draw "circle $cx,$cy $((cx + r)),$cy" \
  -fill none -stroke "$ON_ACCENT" -strokewidth 20 \
  -draw "roundrectangle $((o + 20)),$((o + 20)) $((o + 220)),$((o + 100)) 20,20" \
  -draw "roundrectangle $((o + 20)),$((o + 140)) $((o + 220)),$((o + 220)) 20,20" \
  -stroke none -fill "$ON_ACCENT" \
  -draw "circle $((o + 60)),$((o + 60)) $((o + 74)),$((o + 60))" \
  -draw "circle $((o + 60)),$((o + 180)) $((o + 74)),$((o + 180))" \
  "$TMP/server-app.png"

pnpm --filter server-app exec tauri icon "$TMP/server-app.png" -o "$TMP/icons" >/dev/null
for f in 32x32.png 128x128.png 128x128@2x.png icon.icns icon.ico icon.png; do cp "$TMP/icons/$f" "$OUT/"; done
echo "Server app icons written to $OUT."
