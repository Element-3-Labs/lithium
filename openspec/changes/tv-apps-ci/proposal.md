## Why

Only the server, the desktop app and the website are built by CI. The Android TV, Apple TV, Xbox, Samsung (Tizen) and LG (webOS) apps are only built by hand, and Xbox needs Windows. A break in one of them goes unnoticed until someone tries a build. Separately, the Apple TV app stayed on its loading spinner forever when its secure store could not be read (an unsigned simulator build has no keychain entitlement).

## What Changes

- A new workflow, `lithium-tv-apps`, builds every TV app when its files (or the web UI they wrap) change, and on demand. Each build is uploaded as an artifact:
  - Android: a debug APK (Ubuntu);
  - Xbox: the sideload UWP package (Windows);
  - webOS: the `.ipk` (webOS CLI);
  - Tizen: the folder ready to package and sign with the developer's own Samsung certificate;
  - Apple TV: a simulator build (macOS, no signing).
- The Apple TV app starts signed out, instead of spinning, when its stored session can't be read.

## Capabilities

### New Capabilities

### Modified Capabilities
- `tv-apps`: every TV app is built by CI, and the Apple TV app survives an unreadable store.

## Impact

`.github/workflows/lithium-tv-apps.yml` (new), `apps/appletv/src/lib/session.tsx`. Nothing is released or signed: the artifacts are for testing.
