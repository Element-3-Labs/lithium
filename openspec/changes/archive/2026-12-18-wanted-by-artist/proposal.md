## Why
Wanted › Music lists every wanted album as one flat grid of covers, and the monitored artists as a plain text list below it. With many albums by a few artists, the grid is hard to scan, and the artists have no picture.

## What Changes
- Wanted › Music shows one round artist tile per artist: the artists of the wanted albums and the monitored artists, with "N albums wanted" (or "Every album" / "New albums" for a monitored artist with none yet).
- A tile's picture is the library artist's (theirs, or their newest album's), else the newest wanted album's cover.
- Opening a tile shows that artist's wanted albums, whether they're monitored (with Stop monitoring) and a link back to all artists. The artist's name links to their library page when they're in the library.
- The separate "Monitored artists" list goes: its controls move to the artist's view.
- API: `WantedEntry` gains `artist_item_id` and `artist_poster_url` (albums); `MonitoredArtist` gains `item_id` and `poster_url`.

## Capabilities
### Modified Capabilities
- `monitoring`: Wanted albums are shown by artist.

## Impact
- Server: `api/wanted.rs`, `api/monitoring.rs`; API client regenerated.
- Web: `pages/server/[key]/wanted/index.tsx`, `lib/wanted.ts`.
- Apple TV has no Wanted page: nothing to mirror.
- Website: the automation page and the catalog's "Wanted list".
