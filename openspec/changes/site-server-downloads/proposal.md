## Why

The download page's "Server" card links only to the GitHub release page, so the server archives for each platform and the Docker image are not on the page itself.

## What Changes

- The "Server only" section shows one card per system: Linux, macOS and Windows, each linking its server archive, with the other architectures as extra links (Linux arm64 and 32-bit Arm, Intel Mac, Windows on Arm).
- A Docker card links to the Docker install instructions.
- Only the archives the release has are linked; without a release version, the cards show "Coming soon" as today.
- A desktop card or server card can carry several extra links, not just one.

## Capabilities

### New Capabilities
- `website-downloads`: what the website's download page links to.

### Modified Capabilities

## Impact

`apps/site/src/data/downloads.ts`, `apps/site/src/pages/download.astro`, `apps/site/tests/site.test.ts`.
