## Why
Playlists turned on in Home settings show right after "Recently added", in the middle of Home. People looking for them at the bottom of the page don't find them.

## What Changes
- The playlist rows come last on Home, below the libraries' rows and Rediscover, on the web (desktop, phones, TV web apps) and on Apple TV.

## Capabilities
### Modified Capabilities
- `home-sections`: playlist rows come last.

## Impact
- `apps/web/src/pages/index.tsx`, `apps/appletv/src/app/(app)/index.tsx`; e2e `recent-ui.mjs` checks the order. No server change.
