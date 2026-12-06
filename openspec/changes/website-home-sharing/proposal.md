# Proposal

## Why

Sharing with friends and remote access with no router setup set Lithium apart, yet the homepage only mentions invites in passing.

## What Changes

- **A new homepage section, "Share with your friends":**
  - invites, with the libraries the friend may see;
  - the friend's account on your server, used from the Lithium app;
  - shared playlists;
  - your own domain;
  - friends' own servers, and your own apps from anywhere, marked coming soon.

  Friends' own servers can be linked today, but no app can watch through the link yet, so the section doesn't present it as working.
- **A new `FriendsReach` diagram,** also used on the sharing page.
- **"Hear the moment it's ready"** moves after the wanted list.
- **The household section's** invite point becomes "One household across all your servers".

## Non-goals

- Claiming what isn't usable yet: watching through a friend's linked server, or the apps using remote access away from home.
- Deploying (only when asked).

## Capabilities

### Modified Capabilities
- `website`: the homepage features sharing and remote access.

## Impact

- `apps/site`: the homepage, one diagram, `Visual.astro`, `content.config.ts`, `sharing.yaml`.
