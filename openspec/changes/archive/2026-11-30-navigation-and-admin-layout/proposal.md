## Why
Several changes went into the app on 2026-11-30 without a change of their own, at the product owner's direct request:
- the sidebar and settings layout;
- the server administration frame;
- the player's accent colour;
- two playback fixes: the subtitle cache, and the background work pausing during playback.

This change records them, so the specs match what ships.

## What Changes
- **Sidebar:**
  - Home, Search, then the libraries, with no section title and no server name under the logo;
  - Server (listing the managed servers by name), Settings, the profile entry and Switch profile at the bottom;
  - Sign out moved into Settings → Account.
- **Advanced toggle:** moved from the sidebar to the top right of the Settings and server settings pages.
- **Server administration:**
  - one frame with the server's name as title and one row of section pills: Overview, Libraries, Wanted, Calendar, Downloads, Users, then the settings sections;
  - it opens on the Overview, which shows Recently added and Needs attention first.
- **Player colours:** the player takes the playing title's accent colour, including after Up next or the episode list switch episodes, and gives the page its colours back on close.
- **Subtitles:** an embedded text subtitle track is extracted once per file and kept, and re-timed for each session.
- **Background work:** analysis (media info, thumbnails) waits while anything plays and stops a running job when playback starts.

## Capabilities
### New Capabilities
None.

### Modified Capabilities
- `web-ui`: navigation shell, users and settings, simple by default, adapts to artwork, server administration.
- `streaming`: subtitles.
- `preview-thumbnails`: thumbnails are made in the background.
- `server-overview`: overview page.

## Impact
These are documentation only; the code shipped in commits `b173fe6` to `4de0aae`.
