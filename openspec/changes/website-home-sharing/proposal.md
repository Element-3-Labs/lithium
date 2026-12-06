# Proposal

## Why

Sharing with friends and remote access with no router setup set Lithium apart, yet the homepage only mentions invites in passing.

## What Changes

- **A new homepage section, "Share it, reach it from anywhere":**
  - friends' servers;
  - invites;
  - shared playlists;
  - no router setup;
  - your own domain;
  - your own apps from anywhere, marked coming soon.
- **A new `FriendsReach` diagram,** also used on the sharing page.
- **"Hear the moment it's ready"** moves after the wanted list.
- **The household section's** invite point becomes "One household across all your servers".

## Non-goals

- Claiming that the apps already use remote access away from home: they don't yet.
- Deploying (only when asked).

## Capabilities

### Modified Capabilities
- `website`: the homepage features sharing and remote access.

## Impact

- `apps/site`: the homepage, one diagram, `Visual.astro`, `content.config.ts`, `sharing.yaml`.
