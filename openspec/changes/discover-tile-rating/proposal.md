## Why
Discover's tiles carry each title's rating, but only its page shows it: to compare titles in a row or on a row's page, a person has to open each one.

## What Changes
- A provider title's tile shows its rating out of 10 on the artwork's bottom-right corner, a star and one decimal ("7.4"), read out as "Rated 7.4 out of 10". A title without votes (and every album and artist) shows none.
- It's the same tile everywhere it appears: Discover's rows and row pages, Discover search, the calendar, Home's Discover rows.
- Web and Apple TV.

## Capabilities
### New Capabilities
### Modified Capabilities
- `discover`: the tile shows the rating.

## Impact
- Web: `components/TileBadge.tsx` (`RatingMark`), `components/DiscoverTile.tsx`. Apple TV: the same two files.
- e2e: `apps/web/tests/e2e/discover.mjs`.
- Website: the catalog's Discover entry, the Discover feature page.
