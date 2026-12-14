#!/bin/sh
# Generates every app's splash from the animated logo (assets/lithium-logo-animated.mp4, on black):
# the videos the web UI and the Apple TV app play, and each native launch screen, which shows the
# video's first frame at the same 250 px (dp, pt) the video plays at, so one hands over to the other.
# Needs ffmpeg (with VideoToolbox: run on a Mac) and ImageMagick 7 (`magick`). Rerun after changing the animation, then rebuild the apps.
set -eu
cd "$(dirname "$0")/.."

SRC=assets/lithium-logo-animated.mp4
BG='#141518'                             # the UI's charcoal (DESIGN.md)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
H264='-an -c:v libx264 -profile:v main -crf 22 -preset slow -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -movflags +faststart'
IN='scale=500:500:flags=lanczos:in_color_matrix=bt709:in_range=tv,format=gbrp'
OUT='scale=out_color_matrix=bt709:out_range=tv,format=yuv420p'

# 1. Web UI: on pure black (its near-blacks crushed), which `mix-blend-mode: screen` drops onto the
#    ground whatever the colour management; the first frame is its poster.
# shellcheck disable=SC2086
ffmpeg -v error -y -i "$SRC" -vf "$IN,colorlevels=rimin=0.02:gimin=0.02:bimin=0.02,$OUT" $H264 apps/web/public/splash.mp4
ffmpeg -v error -y -i apps/web/public/splash.mp4 -frames:v 1 -q:v 3 apps/web/public/splash.jpg
# The website's hero loops it (apps/site/src/pages/index.astro), over a gradient in an isolated
# layer where no blend mode reaches the page: transparent instead, its alpha its brightness (exact
# on a dark ground). VP9 for Chrome and Firefox, HEVC with alpha for Safari; 384 px, 192 at 2x.
# Compressed as far as it stays clean at that size (about 80 KB and 95 KB).
A='max(max(r(X,Y),g(X,Y)),b(X,Y))'
ALPHA="scale=384:384:flags=lanczos:in_color_matrix=bt709:in_range=tv,format=gbrp,colorlevels=rimin=0.02:gimin=0.02:bimin=0.02,format=gbrap,geq=r='clip(255*r(X,Y)/max($A,1),0,255)':g='clip(255*g(X,Y)/max($A,1),0,255)':b='clip(255*b(X,Y)/max($A,1),0,255)':a='$A'"
ffmpeg -v error -y -i "$SRC" -vf "$ALPHA,format=yuva420p" -an -c:v libvpx-vp9 -pix_fmt yuva420p -crf 50 -b:v 0 -deadline good -cpu-used 1 -row-mt 1 -auto-alt-ref 0 apps/site/public/logo-animated.webm
ffmpeg -v error -y -i "$SRC" -vf "$ALPHA,format=bgra" -an -c:v hevc_videotoolbox -alpha_quality 0.5 -q:v 28 -tag:v hvc1 -movflags +faststart apps/site/public/logo-animated.mov

# 2. Apple TV: no blend modes in React Native, so the ground is screened into the video itself.
# shellcheck disable=SC2086
ffmpeg -v error -y -i "$SRC" -f lavfi -i "color=c=$BG:s=500x500:r=24" \
  -filter_complex "[0]$IN[v];[1]format=gbrp[b];[v][b]blend=all_mode=screen:shortest=1,$OUT" $H264 apps/appletv/assets/splash.mp4

# The first frame on the ground, 1000 px (250 at 4x); every launch screen is cut from it.
ffmpeg -v error -y -i "$SRC" -f lavfi -i "color=c=$BG:s=1000x1000" \
  -filter_complex "[0]scale=1000:1000:flags=lanczos:in_color_matrix=bt709:in_range=tv,format=gbrp[v];[1]format=gbrp[b];[v][b]blend=all_mode=screen:shortest=1,format=rgb24" \
  -frames:v 1 "$TMP/first.png"
FIRST=$TMP/first.png

# on W H SIZE OUT: the first frame, SIZE px, centred on the charcoal.
on() { magick -size "$1x$2" "xc:$BG" \( "$FIRST" -resize "$3x$3" \) -gravity center -composite "$4"; }

# 3. Apple TV launch screen (expo-splash-screen, imageWidth 250 in app.json).
magick "$FIRST" -resize 500x500 apps/appletv/assets/images/splash-logo.png

# 4. Android: drawable/splash.xml draws it at 250 dp before Android 12; from 12 on, the system
#    splash shows drawable/splash_icon.xml (styles.xml).
magick "$FIRST" apps/android/android/app/src/main/res/drawable-nodpi/splash_logo.png

# 5. iPhone and iPad: the launch storyboard centres it at its size (250 pt).
I=apps/ios/ios/App/App/Assets.xcassets/Splash.imageset
for s in 1:250 2:500 3:750; do magick "$FIRST" -resize "${s##*:}x${s##*:}" "$I/splash@${s%%:*}x.png"; done

# 6. Xbox: the manifest's splash, 620x300 at 100% scale.
on 620 300 250 apps/xbox/Lithium/Assets/SplashScreen.png

# 7. LG (webOS): appinfo.json's splashBackground, the full 1920x1080 screen.
on 1920 1080 250 apps/webos/splash.png

echo "Splash screens generated from $SRC."
