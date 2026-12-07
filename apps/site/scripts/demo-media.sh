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

track() { # $1: artist $2: album $3: year $4: number [$5: title $6: seconds]
  local f="$out/Music/$1/$2 ($3)/$(printf %02d "$4").flac"
  mkdir -p "$(dirname "$f")"
  if [ -n "${5:-}" ]; then
    # Its real title and length (silence: only the player's times show), for captures of the player.
    [ -f "$f" ] || ffmpeg -loglevel error -f lavfi -i "anullsrc=r=44100:cl=stereo" -t "$6" -metadata title="$5" \
      -metadata artist="$1" -metadata album_artist="$1" -metadata album="$2" -metadata date="$3" -metadata track="$4" "$f"
  else
    [ -f "$f" ] || ffmpeg -loglevel error -f lavfi -i "sine=frequency=$((220 + $4 * 40)):duration=2" \
      -metadata artist="$1" -metadata album_artist="$1" -metadata album="$2" -metadata date="$3" -metadata track="$4" "$f"
  fi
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
album() { # $1: artist $2: album $3: year; stdin: "title|seconds" per track
  local n=0 title seconds
  while IFS='|' read -r title seconds; do
    n=$((n + 1))
    track "$1" "$2" "$3" "$n" "$title" "$seconds"
  done
}
# Out of It with its titles and lengths (MusicBrainz release 49f17519-45ae-4ad9-bc7a-28afd7e97141).
n=0
while IFS='|' read -r title seconds; do
  n=$((n + 1))
  track "Brad Sucks" "Out of It" 2008 "$n" "$title" "$seconds"
done <<'TRACKS'
Dropping Out of School|225
Certain Death|231
Fake It|216
Bad Sign|234
There's Something Wrong|210
Gasoline|239
Total Breakdown|141
Understood by Your Dad|173
Out of It|222
You're Not Going Anywhere|218
TRACKS
for n in 1 2 3 4 5 6; do track "Chris Zabriskie" "Divider" 2011 "$n"; done
for n in 1 2 3 4 5 6 7; do track "Josh Woodward" "Breadcrumbs" 2009 "$n"; done
# The Simple Life (CC BY), its warm cover for the phone and tablet captures (MusicBrainz release c428c3e2-6bcb-429f-9546-d7e11fec9f6c).
n=0
while IFS='|' read -r title seconds; do
  n=$((n + 1))
  track "Josh Woodward" "The Simple Life" 2008 "$n" "$title" "$seconds"
done <<'TRACKS'
Heritage Place|241
Go|226
Saturday|269
The Parade|267
Revolution Now|233
Flypaper|163
I'm Letting Go|192
Morning Blue|246
The Bottom|156
Rogue Nation|284
History Repeats|179
Ships|122
On Brevity|190
Flutter By, Butterfly|158
Don't Close Your Eyes|214
Me and Billy Barnum|210
Shadows in the Moonlight|265
Good to Go|189
Memorized|265
The Mission|229
I Wanna Know|158
Afterglow|207
TRACKS

# More albums with covers, for the device captures (MusicBrainz releases 0b397a0b, fed79b91, 6e89ca45, 82a7ffc6).
album "Josh Woodward" "Dirty Wings" 2011 <<'TRACKS'
I Want to Destroy Something Beautiful|228
Stickybee|199
Insomnia|210
Gravity|235
The Vagabond|267
But It Did|211
The Raven and the Swan|233
Cien Volando|186
Omaha|183
Methylchloroisothiazolinone|239
Gallows Hill|266
Nincompoop|112
TRACKS
album "Josh Woodward" "Here Today" 2004 <<'TRACKS'
Incoherent|278
Mona Lisa|241
Dust|286
Troublemaker|238
House in My Head|226
Learn to Fly|205
Nothing in the Dark|284
Soft Orange Glow|194
Morning After|190
Home Improvement|240
Midnight Sun|214
Wake Up|240
Sleepy Thought|270
TRACKS
album "Chris Zabriskie" "Undercover Vampire Policeman" 2012 <<'TRACKS'
The Temperature of the Air on the Bow of the Kaleetan|264
John Stockton Slow Drag|283
There's Probably No Time|312
NirvanaVEVO|191
The 49th Street Galleria|236
That Kid in Fourth Grade Who Really Liked the Denver Broncos|263
Undercover Vampire Policeman|731
TRACKS
album "Chris Zabriskie" "Reappear" 2012 <<'TRACKS'
Unfoldment, Revealment, Evolution, Exposition, Integration, Arson|653
Readers! Do You Read?|305
Out of the Skies, Under the Earth|363
Is That You or Are You You?|301
What True Self? Feels Bogus, Let’s Watch Jason X|371
Chance, Luck, Errors in Nature, Fate, Destruction as a Finale|656
Virtues Inherited, Vices Passed On|372
TRACKS
echo "Demo media in $out: $(find "$out" -type f | wc -l | tr -d ' ') files"
