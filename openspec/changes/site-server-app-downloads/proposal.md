## Why

The download page mixes two different things under "Server only": the Lithium Server app (a tray app with a window, for people without a terminal) and the standalone server archives. The Server app isn't linked at all.

## What Changes

- The page has two server sections: "Lithium Server app" (macOS, Windows, Linux installers: `Lithium-Server_<version>_<triple>.<dmg|msi|AppImage|deb>`) and "Standalone server (binaries)" (the archives and Docker).
- Download links are keyed by section and name, so a name like "macOS" can appear in several sections.
- Download click analytics recognise the Server app's installers (`app: 'server-app'`).

## Capabilities

### New Capabilities

### Modified Capabilities
- `website-downloads`: the Server app gets its own section.

## Impact

`apps/site/src/data/downloads.ts`, `apps/site/src/pages/download.astro`, `apps/site/src/lib/releaseAsset.ts`, `apps/site/tests/site.test.ts`.
