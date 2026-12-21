## Why
Discover's rows mix every rating: a person who only wants well-rated titles has to look at each tile's score.

## What Changes
- Movies and Shows offer a minimum rating as pills under the genres: Any rating, 6+, 7+, 8+.
- With a minimum, TMDB's rows come from its discover list filtered by rating (with at least 100 votes, so a few 10s don't count), as a genre does: Trending and the fixed lists give way to Popular, Best rated, New and Coming soon. "Because you watched…" rows and TVmaze's rows keep only the titles rated enough.
- The choice is kept on the device (local storage on the web, the TV's storage on Apple TV), and a row's own page uses it too.
- Music has no ratings and no minimum. Search isn't filtered.
- Web and Apple TV.

## Capabilities
### New Capabilities
### Modified Capabilities
- `discover`: a minimum rating.

## Impact
- Shared: `packages/core/src/discover/rows.ts` (`minRating`, `MIN_RATINGS`, `parseMinRating`), with tests.
- Web: `lib/discover/minRating.ts`, `pages/discover.tsx`, `pages/discover/[row].tsx`. Apple TV: `lib/minRating.ts`, `app/(app)/discover/index.tsx` and `[row].tsx`, `app/_layout.tsx`.
- e2e: `apps/web/tests/e2e/discover.mjs`. Website: the catalog's Discover entry, the Discover feature page.
