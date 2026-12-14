#!/bin/sh
# Generates every app icon and banner from the logo (assets/lithium-logo.png); the splash screens: scripts/splash.sh.
# Needs ImageMagick 7 (`magick`). Rerun after changing the logo, then rebuild the apps.
set -eu
cd "$(dirname "$0")/.."

LOGO=assets/lithium-logo.png
BG='#000000'                             # black, the logo's own ground (assets/lithium-logo-black.png)
FONT=${FONT:-/System/Library/Fonts/SFNS.ttf}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# 1. The mark: cropped to the drawing (the file has wide transparent margins), faint stray pixels
#    dropped (they show as specks on dark backgrounds), centred on a 1024 px transparent square.
magick "$LOGO" -crop 960x1039+175+90 +repage -channel A -fx 'u<0.06?0:u' +channel \
  -background none -gravity center -extent 1040x1040 -resize 1024x1024 assets/lithium-mark.png
MARK=assets/lithium-mark.png

# mark SIZE OUT: the mark alone, transparent.
mark() { magick "$MARK" -resize "$1x$1" "$2"; }

# tile W H FRACTION OUT: the mark (FRACTION of the shorter side) centred on the charcoal.
tile() {
  s=$(awk "BEGIN { w=$1; h=$2; print int((w<h?w:h) * $3) }")
  magick -size "$1x$2" "xc:$BG" \( "$MARK" -resize "${s}x${s}" \) -gravity center -composite "$4"
}

# app SIZE OUT [circle]: an app icon, the mark on a rounded charcoal square (or a circle).
app() {
  r=$(awk "BEGIN { print int($1 * 0.22) }")
  m=$(awk "BEGIN { print int($1 * 0.78) }")
  if [ "${3:-}" = circle ]; then shape="circle $(($1 / 2)),$(($1 / 2)) $(($1 / 2)),0"; else shape="roundrectangle 0,0 $(($1 - 1)),$(($1 - 1)) $r,$r"; fi
  magick -size "$1x$1" xc:none -fill "$BG" -draw "$shape" \( "$MARK" -resize "${m}x${m}" \) -gravity center -composite "$2"
}

# banner W H OUT: mark and "Lithium" side by side on the charcoal (TV launchers, top shelf).
banner() {
  m=$(awk "BEGIN { print int($2 * 0.62) }")
  pt=$(awk "BEGIN { print int($2 * 0.30) }")
  gap=$(awk "BEGIN { print int($2 * 0.08) }")
  magick "$MARK" -resize "${m}x${m}" "$TMP/banner-mark.png"
  magick -background none -fill '#ececec' -font "$FONT" -pointsize "$pt" label:Lithium "$TMP/banner-name.png"
  magick "$TMP/banner-mark.png" "$TMP/banner-name.png" -background none -gravity center +smush "$gap" "$TMP/banner-pair.png"
  magick -size "$1x$2" "xc:$BG" "$TMP/banner-pair.png" -gravity center -composite "$3"
}

# 2. Web UI: favicon, home-screen icon, and the mark shown in the UI.
mark 64 apps/web/public/favicon.png
app 180 apps/web/public/apple-touch-icon.png
# The web app's install icons (manifest.json): full squares, the platform rounds them.
tile 192 192 0.78 apps/web/public/icon-192.png
tile 512 512 0.78 apps/web/public/icon-512.png
mark 128 apps/web/src/assets/logo.png     # imported by the UI, so file builds resolve it too

# 3. Desktop (Tauri): every format from one rounded icon; keep only the files tauri.conf.json lists.
app 1024 "$TMP/desktop.png"
pnpm --filter desktop exec tauri icon "$TMP/desktop.png" -o "$TMP/desktop-icons" >/dev/null
for f in 32x32.png 128x128.png 128x128@2x.png icon.icns icon.ico icon.png; do cp "$TMP/desktop-icons/$f" apps/desktop/src-tauri/icons/; done
# macOS 26's own icon (Icon Composer): the mark on icon.json's black fill.
cp "$MARK" apps/desktop/src-tauri/icons/Icon.icon/Assets/mark.png

# 4. Android (TV and phones): launcher icons, adaptive foreground, TV banner (splash: scripts/splash.sh).
RES=apps/android/android/app/src/main/res
for pair in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  d=${pair%%:*}; s=${pair##*:}
  app "$s" "$RES/mipmap-$d/ic_launcher.png"
  app "$s" "$RES/mipmap-$d/ic_launcher_round.png" circle
  # Adaptive icons: 108 dp canvas, the launcher shows the middle 66 dp.
  f=$((s * 108 / 48)); m=$((s * 108 / 48 * 60 / 100))
  magick -size "${f}x${f}" xc:none \( "$MARK" -resize "${m}x${m}" \) -gravity center -composite "$RES/mipmap-$d/ic_launcher_foreground.png"
done
printf '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">%s</color>\n</resources>\n' "$BG" > "$RES/values/ic_launcher_background.xml"
mkdir -p "$RES/drawable-xhdpi"
rm -f "$RES/drawable/banner.xml"
banner 640 360 "$RES/drawable-xhdpi/banner.png"

# 5. Samsung (Tizen) and LG (webOS).
app 512 apps/tizen/icon.png
app 80 apps/webos/icon-80.png
app 130 apps/webos/icon-130.png

# 6. Xbox (UWP): tiles are transparent; the manifest's BackgroundColor shows behind them (splash: scripts/splash.sh).
X=apps/xbox/Lithium/Assets
mark 44 "$X/Square44x44Logo.png"
mark 50 "$X/StoreLogo.png"
magick -size 150x150 xc:none \( "$MARK" -resize 100x100 \) -gravity center -composite "$X/Square150x150Logo.png"
magick -size 310x310 xc:none \( "$MARK" -resize 200x200 \) -gravity center -composite "$X/Square310x310Logo.png"
magick -size 310x150 xc:none \( "$MARK" -resize 100x100 \) -gravity center -composite "$X/Wide310x150Logo.png"

# 7. iPhone and iPad: one 1024 px square, opaque (the App Store refuses transparency); iOS rounds it.
tile 1024 1024 0.78 "$TMP/ios.png"
magick "$TMP/ios.png" -alpha off apps/ios/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png

# 8. Apple TV: opaque app icons (the mark) and top shelf images (mark and name).
A=apps/appletv/assets/images
tile 400 240 0.62 "$A/icon-400x240.png"
tile 800 480 0.62 "$A/icon-800x480.png"
tile 1280 768 0.62 "$A/icon-1280x768.png"
banner 1920 720 "$A/icon-1920x720.png"
banner 3840 1440 "$A/icon-3840x1440.png"
banner 2320 720 "$A/icon-2320x720.png"
banner 4640 1440 "$A/icon-4640x1440.png"

echo "Icons generated from $LOGO."
