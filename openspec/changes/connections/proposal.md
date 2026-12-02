# Proposal

## Why
People move to Lithium from Plex, Sonarr, Radarr and Lidarr. What they hold would be lost: each person's watch state, history, playlists and ratings in Plex, and the titles the *arr apps monitor. While both run side by side, Lithium should keep up with them (PRD §1: Lithium replaces these tools; FR-5 monitoring; FR-15 per-user state).

## What Changes
- **Server settings → Connections** (admins): Plex, Sonarr, Radarr and Lidarr, each with its address and key (Plex by signing in), a test, Sync now, and the last result.
- **Plex, one way, every hour:**
  - each mapped person's watched state and resume positions (newer wins);
  - play history with its dates;
  - playlists (theirs) and collections (shared);
  - ratings.
  - Unmatched titles are listed.
- **Sonarr, Radarr, Lidarr, one way, every hour:** monitored shows (with seasons), movies and albums become Lithium's wanted titles, in a chosen library, with mapped quality profiles. They're searched only if the admin asks.
- Nothing is ever written to those apps or removed from Lithium by a sync.

## Capabilities

### New Capabilities
- `connections`: connecting other media apps and syncing from them, one way.

### Modified Capabilities
- None.

## Non-goals
- Writing back to them.
- Jellyfin, Emby, Trakt.
- Plex friends outside the Home.
- Removing what left the source.
- The *arr apps' download history.
