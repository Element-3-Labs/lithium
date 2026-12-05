# Proposal

## Why
The desktop app builds on an Apple-silicon Mac, but it can't be given to people yet:
- it isn't signed or notarized;
- it carries debug logging;
- it has no minimum macOS version and no microphone entitlement;
- it isn't built for Intel Macs, Windows or Linux;
- it can't update itself;
- there's no server download for machines without the app.

## What Changes
- **Release builds** for macOS (Apple silicon and Intel), Windows and Linux, made by a CI workflow from a version tag, as a draft GitHub release:
  - the app installers (`.dmg`, `.msi`/`.exe`, `.deb`, `.AppImage`);
  - server archives (the server, its web UI and FFmpeg).

  Signing and notarization happen when the signing secrets are set.
- **FFmpeg builds** for every platform, made by their own CI workflow into the `ffmpeg-<version>` release. Their SHA-256s live in one committed file that the server pins and release builds check.
- **The app updates itself:** at start it checks the latest release, signed with Lithium's update key, and offers to install it and restart.
- **Release hygiene:**
  - debug-only logging leaves release builds;
  - macOS 12 is the minimum, for the app and the FFmpeg it ships;
  - the hardened runtime gets the microphone entitlement (voice).
- **A server archive serves its own web UI:** the `web/` folder next to the server, without `--ui-dir`.
- **`docs/RELEASING.md`** explains how to release, and the secrets to set.

## Capabilities

### New Capabilities
- None.

### Modified Capabilities
- `desktop-app`: release builds, signing, self-update.

## Non-goals
- Mac App Store and Microsoft Store builds.
- A universal macOS binary (two builds instead).
