## Why
Linked servers share films, shows and videos, but not music, though a friend's music is as worth having as their films.

Implements PRD W4.

## What Changes
- Music libraries can be shared over a link, in both directions, and placed like the others: in a music library, in a new one, or nowhere.
- Only what is shown is copied (names, covers, formats, volume levels, how songs sound). Songs play from their own server, within its limits.
- An album both servers have shows once, when it is certainly the same. A server's own file plays first.
- Linked songs are in search, playlists, favorites, the queue, radios and volume leveling, in every app, the Subsonic and Jellyfin ones included.
- A device's songs loaded ahead count as one stream.

## Capabilities

### Modified Capabilities
- `linked-servers`: music libraries.

## Non-goals
- Keeping linked songs offline, or downloading them.
- Passing a linked server's music on to a third one.

## Impact
- Server: migration 0107, `linked/music.rs`, `linked.rs`, `api/linked.rs` (`/federation/music`), the readers of a song's file (`played_files`). API client regenerated.
- Web: the Linked servers page. The other apps play linked songs with no change.
- Website: the sharing and music pages, the catalog. e2e: `apps/web/tests/e2e/linked-servers.mjs`.
