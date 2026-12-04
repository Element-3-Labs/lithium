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
exec "$mac/lithium-desktop" "$@"
