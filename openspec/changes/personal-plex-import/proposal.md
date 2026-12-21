## Why
Only an admin can connect Plex, and that connection covers the admin's Plex Home. Many people watch on a friend's Plex shared with them, or have a Plex account the admin's connection doesn't reach: they can't bring what they watched.

## What Changes
- Each person can connect their own Plex in **Settings → Watch history**: sign in with Plex (the code at plex.tv/link), choose a server their account opens (their own or shared with them), and what comes over (watched and where they stopped, play history, playlists, ratings), with the same playlist picker as admins.
- What comes over lands on their account only. It's imported now, then every hour, until they disconnect; what came over stays.
- Library collections don't come over (they're the server's). Dated play history comes only from a server they own: Plex gives it only to the server's owner, and the result says so.
- Admins don't see or open a person's Plex in Server → Settings → Connections.
- Web and Apple TV (sign-in by the code and its QR code).

## Capabilities
### New Capabilities
### Modified Capabilities
- `connections`: a person's own Plex import.

## Impact
- Server: migration `0120_personal_plex.sql` (`app_connections.owner_user_id`), `api/my_plex.rs` (`/me/plex…`), `connections/plex.rs` (a personal row reaches its chosen server with its access token), the admin views leave personal rows out. `LITHIUM_PLEX_TV` points plex.tv elsewhere (tests).
- Shared: `packages/core/src/syncResult.ts` (`resultSummary`, moved from the web admin page).
- Web: `components/settings/PlexImport.tsx`, `components/connections/plex.tsx` (shared with the admin card). Apple TV: `components/settings/PlexImport.tsx`.
- Website: the catalog entry, the automation feature page, the Connections docs.
