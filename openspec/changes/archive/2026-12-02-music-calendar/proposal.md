## Why
The calendars list movies and episodes only. Music has release days too: people want to see when an artist they have puts out a new album, and admins want wanted albums on the day they come out.

## What Changes
- The calendar for everyone gains **Music**: upcoming albums and EPs (ListenBrainz fresh releases, fetched by the app). "Only my libraries" keeps albums by artists in the person's music libraries (matched by MusicBrainz artist id); otherwise the week's releases. A Music pill; album cards open the album (the library's copy, or Discover's view). Home's "Coming this week" includes them.
- The admin calendar shows wanted albums on their release date (MusicBrainz first release date, stored on the wanted row and refreshed daily while not out), with the usual states.
- The admin's discover calendar gains albums (ListenBrainz, fetched by the server), each addable to the wanted list and marked when already wanted.

## Capabilities
### Modified Capabilities
- `calendar`: My calendar, Discover calendar; music in the calendar for everyone.

## Impact
- Server: `ProviderUrls.listenbrainz_api`, `metadata/listenbrainz.rs`, migration `0045_wanted_release_date.sql`, `api/calendar.rs`, `api/wanted.rs` (album date at add), `acquire/monitor.rs` (daily refresh of album dates).
- Web: `lib/calendar.ts`, `pages/calendar.tsx`, `components/CalendarEntry.tsx`, `pages/index.tsx`, `pages/server/[key]/calendar.tsx`.
