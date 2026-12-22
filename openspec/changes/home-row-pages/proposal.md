## Why
"Show all" on most Home rows unfolded the row in place into a long grid, pushing every row below it down the page, while Rediscover, the Calendar, playlists and library shelves opened a page. A whole list belongs on a page of its own, which Back leaves.

## What Changes
- Every Home row's "Show all" opens its own page, `/home/<row>`: Now available, Continue watching, New episodes for you, Top watched, Top listened, Recently added, Rediscover (moved from `/rediscover`). It shows the whole list in a grid that pages as you scroll.
- Rows no longer unfold in place ("Show less" is gone).
- Web and Apple TV alike.

## Capabilities
### Modified Capabilities
- `home-sections`: "Show all" opens the row's page.

## Impact
- Web: `pages/index.tsx`, `pages/home/[section].tsx` (was `pages/rediscover.tsx`), `lib/homeRows.tsx`, `components/Row.tsx`.
- Apple TV: `app/(app)/index.tsx`, `app/(app)/home/[section].tsx`, `lib/homeRows.tsx`, `components/Row.tsx`.
- e2e: `apps/web/tests/e2e/home.mjs`, `no-tracking.mjs`.
