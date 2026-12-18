# Proposal

## Why
The Downloads page covers the basics, but someone managing many torrents still has to do common jobs one by one or elsewhere: replacing a dead release, nudging a torrent to find peers, putting one download ahead of the queue, capping or ending one download's sharing, narrowing a long list to one indexer, sending several downloads to a library. Implements FR-7/FR-8 (download client) and W5 (management).

## What Changes
- Fix problems: **Find another release** (removes a grabbed download with its files and searches for the next best release), **Ask for peers now**, **Copy magnet link**, and a **Stalled** filter.
- Queue and speed: **Move to top / bottom**, **Start now** (runs past the queue limit), **speed limits per download**, **sharing goal per download** and **Stop sharing now**.
- Find and organize: **filters by indexer and by library**, **Choose a library** for several downloads at once, and **totals** for what's shown or selected.
- Work fast: **keyboard shortcuts** on the page, and the page **remembers** its filter, sort and search per server.

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `downloads`: new per-download actions and settings (replace, announce, start now, limits, sharing, stop sharing).

## Impact
- DB: `downloads.start_now`, `download_limit`, `upload_limit`, `seed_ratio`, `seed_minutes`.
- API: `POST /downloads/{id}/replace`, `/announce`, `/start-now`, `/stop-sharing`; `PUT /downloads/{id}/limits`, `/sharing`; new fields on `Download`. Regenerated `packages/api-client`.
- Web: Downloads page, a "Speed and sharing" dialog, the shortcuts list. Website catalog and Downloads page.
- Other apps: the Downloads page is web only (the desktop app wraps it); Apple TV has no Downloads screen.

## Non-goals
- Adding or editing trackers, renaming torrents, moving their data folder.
- Automatic replacement of stalled downloads (this change gives the manual action).
