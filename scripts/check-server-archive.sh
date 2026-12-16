#!/bin/sh
# Checks that a release's server archive works on its own: unpacked in an empty folder and started
# with no FFmpeg on its PATH, it serves the web UI, takes the first account, scans a video and
# plays it, as it is and converted. Needs only a shell, tar and curl (the Linux build containers).
#
# Usage: scripts/check-server-archive.sh <lithium-server-….tar.gz> [port]
set -eu
archive=$1
port=${2:-18099}
base="http://127.0.0.1:$port"
api="$base/api/v1"
work=$(mktemp -d)
pid=""
stop() {
  code=$?
  trap - EXIT
  [ -z "$pid" ] || { kill "$pid" && wait "$pid"; } 2>/dev/null || true
  [ "$code" = 0 ] || { echo "the server's log:"; tail -40 "$work/log"; } >&2 2>/dev/null || true
  rm -rf "$work"
  exit "$code"
}
trap stop EXIT
trap 'exit 130' INT TERM
fail() {
  echo "error: $1" >&2
  exit 1
}
# The first value of a field in a JSON answer.
field() { grep -oE "\"$1\":(\"[^\"]*\"|[0-9.]+)" | head -1 | sed -E 's/^"[^"]*"://; s/"//g'; }
# Runs a command until it prints something, 60 seconds at most.
wait_for() {
  what=$1
  shift
  tries=0
  while [ "$tries" -lt 120 ]; do
    found=$("$@" 2>/dev/null || true)
    [ -z "$found" ] || { echo "$found"; return; }
    kill -0 "$pid" 2>/dev/null || fail "the server stopped before $what"
    sleep 0.5
    tries=$((tries + 1))
  done
  fail "60 seconds without $what"
}

mkdir "$work/app" "$work/home" "$work/media"
tar -xzf "$archive" -C "$work/app"
app=$(echo "$work"/app/lithium-server-*)
path=/usr/bin:/bin
for tool in ffmpeg ffprobe; do
  if PATH=$path command -v "$tool" >/dev/null; then fail "$tool is in $path here: the archive's own wouldn't be what is tested"; fi
done
curl -s -o /dev/null "$base" && fail "port $port is taken"

# The metadata sites aren't asked: a release doesn't wait for them, or fail with them.
env -i PATH=$path HOME="$work/home" HTTPS_PROXY=http://127.0.0.1:9 \
  "$app/lithium-server" --data-dir "$work/data" --port "$port" --discovery false >"$work/log" 2>&1 &
pid=$!
wait_for "an answer" curl -fs "$api/health" >/dev/null
# Read whole, then searched: `curl | grep -q` can fail on the closed pipe.
curl -fs "$base/" >"$work/page" || fail "the web UI's page isn't served"
script=$(grep -oE '/assets/[^"]+\.js' "$work/page" | head -1)
[ -n "$script" ] || fail "the web UI's page isn't served"
curl -fs -o /dev/null "$base$script" || fail "the web UI's script isn't served"
echo "started, and serves the web UI"

post() { curl -fsS -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d "$2" "$api$1"; }
get() { curl -fsS -H "Authorization: Bearer $token" "$api$1"; }
token=""
token=$(post /setup '{"username":"owner","display_name":"Owner","password":"a long enough password"}' | field token)
[ -n "$token" ] || fail "setup gave no session"

"$app/ffmpeg" -v error -f lavfi -i testsrc2=s=640x360:d=12 -f lavfi -i sine=d=12 \
  -c:v libopenh264 -b:v 800k -pix_fmt yuv420p -c:a aac "$work/media/Night Sky (2021).mp4"
library=$(post /libraries "{\"name\":\"Films\",\"kind\":\"movies\",\"folders\":[\"$work/media\"]}" | field id)
first_item() { get "/libraries/$library/items" | field id; }
item=$(wait_for "a film in the library" first_item)
file=$(get "/items/$item" | sed 's/.*"files":\[//' | field id)
get "/files/$file/info" | grep '"h264"' >/dev/null || fail "ffprobe didn't read the video"
echo "set up, and scanned a film"

play() { post "/files/$file/playback" "$1" >"$work/session"; }
play '{"capabilities":{"containers":["mp4"],"video_codecs":["h264"],"audio_codecs":["aac"],"hls":true}}'
[ "$(field method <"$work/session")" = direct ] || fail "not played as it is: $(cat "$work/session")"
curl -fsS -o "$work/played" "$base$(field url <"$work/session")"
cmp "$work/played" "$work/media/Night Sky (2021).mp4" || fail "the file played isn't the film"

play '{"capabilities":{"video_codecs":["h264"],"audio_codecs":["aac"],"hls":true},"max_bitrate":300000}'
[ "$(field method <"$work/session")" = transcode ] || fail "not converted: $(cat "$work/session")"
url=$base$(field url <"$work/session")
curl -fsS "$url" >"$work/playlist"
init=$(sed -n 's/.*URI="\([^"]*\)".*/\1/p' "$work/playlist" | head -1)
segment=$(grep -v '^#' "$work/playlist" | head -1)
[ -n "$init" ] && [ -n "$segment" ] || fail "no segment in the playlist: $(cat "$work/playlist")"
curl -fsS "${url%/*}/$init" "${url%/*}/$segment" >"$work/converted.mp4"
"$app/ffprobe" -v error -show_entries stream=codec_name -of csv=p=0 "$work/converted.mp4" | grep h264 >/dev/null || fail "the converted part has no picture"
echo "played it, as it is and converted"
echo "$(basename "$archive") works on its own"
