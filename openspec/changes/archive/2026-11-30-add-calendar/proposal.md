## Why

PRD FR-9 asks for two calendars:
- **My calendar:** upcoming episodes and movie releases for what you follow, with their status.
- **Discover calendar:** upcoming releases from the providers, filterable, so new titles can be added from there.

Wanted entries already carry episode air dates, but nothing shows them by date, and movies have no release dates.

## What Changes

- **Movie release dates.** Wanted movies get cinema, digital and physical dates from TMDB.
  - They use the region of the metadata language (`en-US` → US); when it has none, the earliest date anywhere.
  - They are fetched when a movie is added and refreshed daily, with shows' episodes.
- `GET /api/v1/calendar?from&to` (at most 62 days) lists, by date:
  - wanted episodes airing;
  - wanted movies' cinema, digital and physical releases;
  - each with a status: `upcoming`, or for past dates `available`, `downloading` or `missing`.
- `GET /api/v1/calendar/discover?kind=movie|show&from&to` (at most 14 days) lists upcoming releases:
  - movies from TMDB discover (cinema and digital, by popularity, in the region; needs the TMDB key);
  - episodes airing from TVmaze's TV and web schedules (season premieres and new shows first).

  Each entry carries genres and network, the provider id to add it, and the `wanted_id` when it's already wanted. Schedules are cached for an hour.
- **UI:** a Calendar page in the admin navigation.
  - It shows a week agenda with previous and next week.
  - "Mine" shows status colours. "Discover" has type, genre and network filters, and an Add button that opens the wanted dialog straight on that title.

Non-goals:
- album releases (music isn't monitored yet);
- an iCal feed;
- calendars for non-admin users. The wanted list itself is admin-only.

## Capabilities

### New Capabilities
- `calendar`: my calendar and discover calendar.

### Modified Capabilities
- `monitoring`: wanted movies carry release dates, refreshed daily.

## Impact

- Migration 0023: `wanted.cinema_date`, `digital_date` and `physical_date`.
- `metadata::tmdb`: `release_dates`, `discover_movies` and `movie_genres`. `metadata::tvmaze`: `schedule`.
- `acquire::monitor`: refreshes movies too.
- New `api::calendar`.
- UI: `/calendar`; `WantedAddDialog` accepts a preselected title.
