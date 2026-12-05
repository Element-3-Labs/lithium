## Why
A wanted movie stays on the Wanted list after it is downloaded and imported, as "Available", forever. The list fills with finished titles and stops being a list of what is still wanted.

## What Changes
- A wanted entry leaves the list once nothing is left to get:
  - a movie or album, when its file in the library is at or above the profile's quality cutoff (a file whose quality can't be read counts as done). One still "Looking for better quality" stays until an upgrade reaches the cutoff;
  - a show, when it has ended and every monitored episode is in the library at or above the cutoff. A running show stays to grab new episodes.
- The check runs after each import and in the monitor's daily refresh, so entries already finished today leave too.
- Leaving deletes the wanted entry. As removing one by hand already does, files and downloads stay. Downloads lose their link (`wanted_id` becomes null); requests keep their status from the library item.
- Shows store whether they have ended (`wanted.ended`, from TVmaze's status), refreshed with their episodes.
- Downloads page: an imported download with no wanted entry reads "Added to <folder>", not "Not in a library yet".

## Impact
- Server: migration (`wanted.ended`), `metadata/tvmaze.rs` (status), `acquire/monitor.rs` (done check, refresh), `acquire/import.rs` (check after import), tests.
- Web: `pages/server/[key]/downloads.tsx` (imported rows without a wanted entry).
