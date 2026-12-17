## Why
An artist could only be followed from their page, so only once one of their albums was already in a library. Admins want to follow an artist or band they don't have yet, from Wanted.

## What Changes
- "Add an artist" on Wanted's Music tab (next to Add an album, and in its empty state): search MusicBrainz for an artist or a band, choose the music library, the quality, and all their albums or only new ones from now on.
- Server: `GET /discover/search?kind=artist` (admins; marks artists already monitored) and `POST /monitored-artists` (the name comes from MusicBrainz; `409` when already followed).
- The followed artist shows under Monitored artists; their albums join Wanted on the artist check, which runs right away.

## Impact
- `crates/lithium-server`: `api/wanted.rs`, `api/monitoring.rs`, routes; api-client regenerated.
- Web: Wanted page and `WantedAddDialog` (every web-UI shell). Apple TV has no Wanted page.
- e2e: `apps/web/tests/e2e/wanted-add.mjs`. Website: automation feature page and catalog.
