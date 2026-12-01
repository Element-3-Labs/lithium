# Proposal

## Why
FR-9 / W7 ask for a calendar of upcoming releases. Today only admins have one, under Servers. Everyone else has no way to see when the next episode of their shows airs, or which movies come out this week, and no easy way to request them.

## What Changes
- A **Calendar** page in the main nav for every signed-in person:
  - It lists, day by day for a week, movie releases (TMDB) and TV and streaming episodes (TVmaze).
  - It opens on **Only my libraries**, the titles one of their servers already has. A toggle shows everything coming out.
  - Filters: Movies / Shows / Both, genre, and network. Week navigation: previous, next and "This week".
  - Each entry is a Discover tile. It opens the title page, which has the trailer, details and "Request to add" for titles that aren't here. "Request to add" is also in the tile's menu (right-click or long press). Tiles say "In your library" or "Requested".
- A Home row **Coming this week**, after "New episodes for you". It shows the next 7 days from the person's libraries, links to Calendar, and can be switched off in Home settings.
- A batch server check, `POST /api/v1/items/present`. It says which of up to 1000 titles (given by provider ids) the caller can see. Discover's "In your library" badges use it too, instead of one lookup per title.
- The Home layout requirement also records the one-line collection summary at the top of Home (counts and size), added just before this change.

## Capabilities

### New Capabilities
_None._

### Modified Capabilities
- `calendar`: adds the Calendar for everyone, its filters, and the batch "which titles are here" check.
- `home-sections`: Home layout gains the summary line and the "Coming this week" row.

## Non-goals
- Music releases on the calendar (FR-9 mentions them; no provider is wired in the client yet).
- Exporting the calendar (iCal) or notifications for releases.
- Server-side caching of provider schedules: the client already caches TMDB and TVmaze answers.
- Changing the admin calendar under Servers.

## Impact
- Server: `api/search.rs` (new handler, shared lookup query), `api/mod.rs` (route), the `search` integration tests, and the generated `packages/api-client`.
- Web:
  - New files: `lib/calendar.ts`, `pages/calendar.tsx`.
  - Changed files: `lib/discover/servers.ts` (`hereOn` uses the batch check), `lib/discover/tvmaze.ts` (TheTVDB and IMDb ids kept), `lib/discover/cache.ts` (`Found.ids`), `components/AppNav.tsx`, `pages/index.tsx`, `lib/homeSections.ts`, `components/HomeSettings.tsx`.
  - Tests: unit tests, plus a new e2e script `calendar.mjs`.
- Calls to outside providers: up to 14 TVmaze requests a week (cached) and up to 5 TMDB pages. They are made from the browser, as Discover already does.
