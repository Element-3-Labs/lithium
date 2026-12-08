#!/bin/sh
# Cargo runner on macOS: runs the desktop app from inside a minimal "Lithium (dev).app", so macOS knows
# it (notifications need an app bundle: see src/macos/notify.m). Other programs run as they are.
# Its identifier is the binary's name, the one a bare dev run already had, so its web data stays.
set -e
exe="$1"
shift
[ "$(basename "$exe")" = "lithium-desktop" ] || exec "$exe" "$@"
# Absolute: `open -a` reads a relative path as an app name.
dir="$(cd "$(dirname "$exe")" && pwd)"
# Named apart from an installed Lithium, in the Dock, the menu bar and the app switcher.
app="$dir/dev/Lithium (dev).app"
mac="$app/Contents/MacOS"
mkdir -p "$mac" "$app/Contents/Resources"
# Linked rather than copied: the binaries are large and rebuilt often.
ln -f "$exe" "$mac/lithium-desktop" 2>/dev/null || cp -f "$exe" "$mac/lithium-desktop"
# The bundled server is found next to the app's executable.
if [ -e "$dir/lithium-server" ]; then ln -f "$dir/lithium-server" "$mac/lithium-server" 2>/dev/null || cp -f "$dir/lithium-server" "$mac/lithium-server"; fi
cp -f "$(dirname "$0")/../icons/icon.icns" "$app/Contents/Resources/icon.icns"
# macOS 26 sets icons without its own format on a grey plate: compile Icon.icon (Xcode 26's actool) when there is one.
iconname=""
if xcrun actool --version 2>/dev/null | grep -A1 short-bundle-version | grep -q '<string>2[6-9]'; then
  xcrun actool "$(cd "$(dirname "$0")/../icons" && pwd)/Icon.icon" --compile "$app/Contents/Resources" --app-icon Icon \
    --output-partial-info-plist "$dir/dev/icon.plist" --platform macosx --target-device mac --minimum-deployment-target 12.0 >/dev/null 2>&1 \
    && iconname="<key>CFBundleIconName</key><string>Icon</string>"
fi
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>lithium-desktop</string>
<key>CFBundleName</key><string>Lithium (dev)</string>
<key>CFBundleDisplayName</key><string>Lithium (dev)</string>
<key>CFBundleExecutable</key><string>lithium-desktop</string>
<key>CFBundleIconFile</key><string>icon.icns</string>
$iconname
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
echo "Lithium's output: $log"
# One dev app at a time: a rebuild stops this script without a signal, leaving its app open.
# pkill reads a pattern: match the path without its parentheses (and the bundle it had before, Lithium.app).
pkill -f "$dir/dev/Lithium.{1,7}app/Contents/MacOS/lithium-desktop" 2>/dev/null && sleep 0.5
# The dev settings (LITHIUM_SERVER_BIN, RUST_LOG…) go along; Launch Services starts with a clean environment.
envs=$(env | grep -E '^(LITHIUM_|RUST_)' | sed 's/^/--env /')
# No cleanup on a signal: exiting normally there tells the dev tool the app was closed, and it
# stops instead of rebuilding. The next run closes this run's app (above).
# shellcheck disable=SC2086
open -W -n -o "$log" --stderr "$log" $envs -a "$app" --args "$@" &
wait $!
