## Why
A new show that TMDB has but TVmaze doesn't list yet (e.g. "Mascarade", 2026) appears in Search's "More titles", but opening it says "It may have been removed, or it isn't shared with you": its page needs TVmaze's lookup, which finds nothing.

## What Changes
- When TVmaze's lookup finds no show for a TheTVDB or IMDb id, the apps (web and Apple TV, through `packages/core`) build the show's page from TMDB instead: poster, overview, genres, cast, trailer, ratings and seasons with their episodes.
- Such a show can't be requested (the server follows shows by TVmaze id): the page shows no "Request to add" button and says "Not on your servers. It can be requested once TVmaze lists it."

## Capabilities
### Modified Capabilities
- `discover`: a show TVmaze doesn't list opens from TMDB.

## Impact
- `packages/core/src/discover/tmdb.ts` (`tmdbShow`), `discover/detail.ts`; `NotHere` on web and Apple TV.
- e2e: `apps/web/tests/e2e/discover.mjs`.
