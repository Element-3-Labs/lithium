## Why
The server can follow an artist (their new albums join Wanted) through `PUT /items/{id}/monitoring`,
and the Wanted page lists followed artists, but no page offered it: only a Lidarr import followed
artists. The website says you can add an artist to your wanted list. And no browser test walked
adding a movie, a show and an artist to Wanted.

Implements PRD FR-5 (monitoring) and W-x (Wanted).

## What Changes
- An artist's page shows the "Monitored" switch to admins when the artist is matched to MusicBrainz:
  "New albums join Wanted." Turned off there or from the Wanted page's "Monitored artists", it stops.
- E2e `wanted-add.mjs`: a movie (TMDB) and a show (TVmaze) added from the Wanted page, an artist
  followed from their page; all three on the Wanted page; the artist unfollowed again.

## Capabilities

### New Capabilities
- none

### Modified Capabilities
- `monitoring`: admins follow an artist from their page.

## Non-goals
- Apple TV: it has no Monitored switch for movies or shows either; admin monitoring stays on the
  web, desktop and phone apps.
- Following an artist not in a library (from Discover).

## Impact
- Web: `pages/title/[ref].tsx` (when the switch shows), `components/MonitorSwitch.tsx` (artist hint).
- E2e: `tests/e2e/wanted-add.mjs`, `run.mjs`, `fixture.mjs` (the artist's id).
