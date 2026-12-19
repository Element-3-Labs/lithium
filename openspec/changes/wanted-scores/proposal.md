## Why
A wanted movie or show's page shows its title, year and status, but none of the scores Lithium already reads elsewhere (Discover, library titles). Deciding whether to keep wanting a title, or which to grab first, needs them there too.

## What Changes
- A wanted movie or show shows its score chips under the title: TMDB's (read as Discover reads it, from the app's or a server's TMDB key) and IMDb, Rotten Tomatoes and Metacritic from the server's OMDb key (`GET /api/v1/scores`, cached there).
- Same chips, icons-or-names preference and no focus stops as on a Discover title page. Nothing shows when no source has a score; without an OMDb key, TMDB's alone. Albums: nothing (no score source for them).
- Wanted list tiles stay as they are.

## Capabilities
### Modified Capabilities
- `monitoring`: a wanted movie or show shows its scores.

## Impact
- `apps/web/src/pages/server/[key]/wanted/[id].tsx`.
- No server or API change. The Apple TV app has no wanted title page, so nothing to mirror there.
- e2e: `apps/web/tests/e2e/grab.mjs` (its stubbed wanted movie). Website: the "Wanted list" catalog entry, automation and library feature pages.
