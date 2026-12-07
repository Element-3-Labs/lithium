## Why

An album's page never names its artist. The only way to the artist is the "⋯" menu's "Go to artist", which breaks the rule that every name links to its page and leaves no visible way back up from an album.

## What Changes

- An album's page shows its artist's name under the title, linked to the artist's page.
- The `music` e2e script checks the link.

## Capabilities

### New Capabilities

### Modified Capabilities
- `web-ui`: an album's page names its artist, with a link.

## Impact

- `apps/web/src/pages/title/[ref].tsx`: the name was already loaded for the queue; it is now shown.
- `apps/web/tests/e2e/music.mjs`.
- Not covered: an album from Discover that isn't in a library still names its artist as plain text, because its details carry no artist id.
