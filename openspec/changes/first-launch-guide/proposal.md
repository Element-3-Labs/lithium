# Proposal

## Why
A new Lithium leaves people on separate screens (connect, a 3-step server setup, a checklist about server accounts) and every other part of setting up — household, Plex, other servers, other devices, remote access, downloads — sits in its own settings page. Some people don't want a "server" at all: they want their files on this computer.

## What Changes
- The first screen offers four plain choices: my files on this computer (desktop), a Lithium at home or elsewhere, join my household, from another device.
- "My files on this computer" runs the desktop's bundled server for this computer only (loopback, no discovery), without calling it a server; "Share with your other devices" later opens it to the network.
- The setup wizard grows: you → your media → posters → your household (family with PINs and kids limits) → your Plex history → done. Every step after the account can be skipped.
- The checklist on Home covers what's left: household, other servers, your other devices, access from outside, downloads, Plex, each ticking itself.
- A household can take in another server after it's created ("Add a server").

## Capabilities

### New Capabilities
- `first-launch`: the welcome choices, the setup wizard's steps, the setup checklist, local-only desktop use.

### Modified Capabilities
<!-- none: households and desktop-app requirements are extended in first-launch -->

## Impact
- Web: `pages/connect.tsx`, `pages/setup.tsx`, `components/SetupBanner.tsx`, `pages/settings/household.tsx`, new `PersonFields`/`PlexConnect` components, `lib/household.ts` (`addServer`).
- Core: `packages/core/src/setup.ts`.
- Desktop: `start_server(shared)` in the Tauri shell.
