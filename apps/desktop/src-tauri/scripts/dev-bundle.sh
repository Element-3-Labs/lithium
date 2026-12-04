#!/bin/sh
# Cargo runner on macOS: runs the desktop app from inside a minimal Lithium.app, so macOS knows
# it (notifications need an app bundle: see src/macos/notify.m). Other programs run as they are.
# Its identifier is the binary's name, the one a bare dev run already had, so its web data stays.
set -e
exe="$1"
shift
[ "$(basename "$exe")" = "lithium-desktop" ] || exec "$exe" "$@"
dir="$(dirname "$exe")"
app="$dir/dev/Lithium.app"
mac="$app/Contents/MacOS"
mkdir -p "$mac" "$app/Contents/Resources"
# Linked rather than copied: the binaries are large and rebuilt often.
ln -f "$exe" "$mac/lithium-desktop" 2>/dev/null || cp -f "$exe" "$mac/lithium-desktop"
# The bundled server is found next to the app's executable.
if [ -e "$dir/lithium-server" ]; then ln -f "$dir/lithium-server" "$mac/lithium-server" 2>/dev/null || cp -f "$dir/lithium-server" "$mac/lithium-server"; fi
cp -f "$(dirname "$0")/../icons/icon.icns" "$app/Contents/Resources/icon.icns"
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>lithium-desktop</string>
<key>CFBundleName</key><string>Lithium</string>
<key>CFBundleExecutable</key><string>lithium-desktop</string>
<key>CFBundleIconFile</key><string>icon.icns</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSMicrophoneUsageDescription</key><string>Lithium listens while you hold the voice key, to understand your command.</string>
<key>NSSpeechRecognitionUsageDescription</key><string>Lithium turns what you say into a command, on this Mac.</string>
</dict></plist>
PLIST
codesign --force --sign - "$app" >/dev/null 2>&1 || true
# Opened by Launch Services, as Finder would: the app is then its own "responsible" process, so
# macOS asks for the microphone, speech or Desktop folder in Lithium's name. Run as a child of the
# terminal, macOS asks the terminal instead, and kills the app for the microphone (no usage text).
log="$dir/dev/lithium.log"
: > "$log"
# The dev settings (LITHIUM_SERVER_BIN, RUST_LOG…) go along; Launch Services starts with a clean environment.
envs=$(env | grep -E '^(LITHIUM_|RUST_)' | sed 's/^/--env /')
# One dev app at a time: a rebuild doesn't always stop the previous run's app.
pkill -f "$mac/lithium-desktop" 2>/dev/null && sleep 0.5
before=$(pgrep -f "$mac/lithium-desktop" | tr '\n' ' ')
# shellcheck disable=SC2086
open -W -n -o "$log" --stderr "$log" $envs -a "$app" --args "$@" &
opened=$!
tail -n +1 -f "$log" &
tailing=$!
# This run's app: the one that wasn't there before (a rebuild's next run must not close it).
mine=""
for _ in $(seq 1 100); do
  for pid in $(pgrep -f "$mac/lithium-desktop"); do
    case " $before " in *" $pid "*) ;; *) mine=$pid ;; esac
  done
  [ -n "$mine" ] && break
  sleep 0.1
done
# Stopped (a rebuild, Ctrl+C): this run's app goes with it.
trap '[ -n "$mine" ] && kill "$mine" 2>/dev/null; kill $tailing 2>/dev/null; exit 0' INT TERM HUP
wait $opened
kill $tailing 2>/dev/null
