#!/bin/sh
# Signs programs with Lithium's Developer ID (hardened runtime, secure timestamp) and has Apple
# notarize them, so macOS opens them after a browser download. For the server archive's programs:
# the apps are signed and notarized by Tauri. Run in CI with the signing secrets in the environment:
# APPLE_CERTIFICATE (base64 .p12), APPLE_CERTIFICATE_PASSWORD, APPLE_SIGNING_IDENTITY, APPLE_ID,
# APPLE_PASSWORD (an app-specific password) and APPLE_TEAM_ID.
#
# Usage: scripts/macos-sign.sh <program>...
set -eu
[ $# -gt 0 ] || { echo "usage: $0 <program>..." >&2; exit 2; }
work=$(mktemp -d)
keychain="$work/lithium-sign.keychain-db"
password=$(openssl rand -hex 16)
cleanup() { security delete-keychain "$keychain" 2>/dev/null || true; rm -rf "$work"; }
trap cleanup EXIT

# A keychain of its own, holding the certificate only for this run.
echo "$APPLE_CERTIFICATE" | base64 --decode >"$work/certificate.p12"
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 3600 "$keychain"
security unlock-keychain -p "$password" "$keychain"
security import "$work/certificate.p12" -k "$keychain" -P "$APPLE_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
# shellcheck disable=SC2046 # the keychain list is a list of paths
security list-keychains -d user -s "$keychain" $(security list-keychains -d user | tr -d '"')

for program in "$@"; do
  codesign --force --options runtime --timestamp --keychain "$keychain" --sign "$APPLE_SIGNING_IDENTITY" "$program"
  codesign --verify --strict "$program"
done

# Apple notarizes a zip of them; programs outside an app can't be stapled, so macOS checks the
# ticket online the first time one opens.
mkdir "$work/programs"
cp "$@" "$work/programs/"
ditto -c -k "$work/programs" "$work/programs.zip"
xcrun notarytool submit "$work/programs.zip" --apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" --team-id "$APPLE_TEAM_ID" --wait
echo "signed and notarized: $*"
