# Proposal

## Why
The sidebar scrolls once there are a few libraries and playlists, and everyone gets the same one.

## What Changes
- The logo alone on top, then one row of icon buttons (Search, which opens the quick finder; Discover; Calendar; Requests) above Home and the libraries.
- Playlists fold, show three pinned ones, then "All playlists".
- Servers you manage, Offline, Settings, Switch profile and "Customize the sidebar" move into a menu on the person at the bottom.
- Settings → Sidebar: show, hide and reorder Home, each library and Playlists; kept per person on their account, on every device.

## Capabilities

### New Capabilities
- `sidebar`: the sidebar's layout and each person's arrangement of it.

### Modified Capabilities
<!-- none -->

## Impact
Server: `users.sidebar` (migration 0056), `GET`/`PUT /me/sidebar`. Web: `AppNav`, `PlaylistNav`, `lib/sidebar.ts`, `pages/settings/sidebar.tsx`; e2e scripts that used the moved links.
