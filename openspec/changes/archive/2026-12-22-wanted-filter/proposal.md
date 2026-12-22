## Why

Wanted grows long (a monitored show, an artist's whole discography): finding one title means scrolling the grid.

## What Changes

- Wanted gets a search field above its list. Typing filters what's shown, as you type, on the server's list already loaded: movies and shows by title, albums by title or artist, and on Music the artist tiles by the artist's name or one of their wanted albums.
- The text is kept in the address (`?q=`), so Back and a shared link keep it, and it stays when switching between Movies, Shows and Music.
- When nothing matches: "Nothing wanted matches “…”." with a way to clear it.

## Capabilities

### New Capabilities

### Modified Capabilities
- `monitoring`: a filter on the Wanted page.

## Impact

- `apps/web/src/pages/server/[key]/wanted/index.tsx` and `lib/wanted.ts` (the match, unit-tested). Every app built on the web UI gets it; the Apple TV app has no Wanted page.
- e2e: `apps/web/tests/e2e/wanted-add.mjs`.
- Website: a point on the automation page (`apps/site/src/content/features/automation.yaml`) and the catalog entry.
