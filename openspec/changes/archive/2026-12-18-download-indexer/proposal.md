## Why
The Downloads page doesn't say where a download came from. With several indexers, an admin can't tell which tracker a release was grabbed from: whose seeding rules it follows, or which tracker to blame for a bad release.

## What Changes
- `GET /api/v1/downloads` gives each download its indexer's name (`indexer_name`), when it was grabbed from one.
- The Downloads page shows "From <indexer>" in each download's details line, and the filter box matches it.
- Downloads added by hand (a magnet link or a `.torrent` file) show nothing there. A download whose indexer was removed since shows nothing either.

## Capabilities
### Modified Capabilities
- `downloads`: the list names each download's indexer.

## Impact
- Server: `acquire/torrents.rs` (`Download`, `list`); API client regenerated.
- Web: `pages/server/[key]/downloads.tsx`. Desktop, phones and TVs run this page. Apple TV has no Downloads page: unchanged.
- Website: the downloads feature page.
