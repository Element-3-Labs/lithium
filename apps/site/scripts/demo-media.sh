#!/usr/bin/env bash
# Seeds a demo media folder for the site's screenshots: tiny generated files named after works
# that are in the public domain everywhere or under open licenses, so the server matches them
# (posters and details from TMDB / MusicBrainz) without showing any work we may not show.
# Usage: scripts/demo-media.sh <media-dir>      then add <media-dir>/Movies and /Music as libraries.
# Before publishing a capture, check each title in it is credited in src/content/legal/credits.md.
set -euo pipefail
out=${1:?usage: demo-media.sh <media-dir>}
command -v ffmpeg >/dev/null || { echo "ffmpeg is required" >&2; exit 1; }

video() { # $1: path
  mkdir -p "$(dirname "$1")"
  [ -f "$1" ] || ffmpeg -loglevel error -f lavfi -i testsrc=duration=2:size=320x240:rate=24 \
    -f lavfi -i sine=frequency=440:duration=2 -c:v libx264 -c:a aac -shortest "$1"
}

track() { # $1: artist $2: album $3: year $4: number
  local f="$out/Music/$1/$2 ($3)/$(printf %02d "$4").flac"
  mkdir -p "$(dirname "$f")"
  [ -f "$f" ] || ffmpeg -loglevel error -f lavfi -i "sine=frequency=$((220 + $4 * 40)):duration=2" \
    -metadata artist="$1" -metadata album_artist="$1" -metadata album="$2" -metadata date="$3" -metadata track="$4" "$f"
}

# Blender Foundation open movies (CC BY).
# Public-domain films whose director, writers and composer died more than 70 years ago,
# so they are free in Switzerland and the EU as well as the US.
movies=(
  "Big Buck Bunny (2008)" "Elephants Dream (2006)" "Sintel (2010)" "Tears of Steel (2012)"
  "Cosmos Laundromat (2015)" "Caminandes: Llamigos (2016)" "Agent 327: Operation Barbershop (2017)"
  "Spring (2019)" "Sprite Fright (2021)" "Charge (2022)" "Wing It! (2023)"
  "Nosferatu (1922)" "The Cabinet of Dr. Caligari (1920)" "A Trip to the Moon (1902)"
  "Battleship Potemkin (1925)" "The Great Train Robbery (1903)"
)
for m in "${movies[@]}"; do video "$out/Movies/$m/$m.mkv"; done

# Albums released under Creative Commons licenses (check each license on its release page).
for n in 1 2 3 4 5 6 7 8; do track "Brad Sucks" "Out of It" 2012 "$n"; done
for n in 1 2 3 4 5 6; do track "Chris Zabriskie" "Divider" 2014 "$n"; done
for n in 1 2 3 4 5 6 7; do track "Josh Woodward" "Breadcrumbs" 2015 "$n"; done

echo "Demo media in $out: $(find "$out" -type f | wc -l | tr -d ' ') files"
