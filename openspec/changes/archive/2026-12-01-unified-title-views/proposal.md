## Why
A title that isn't on any server (Discover's not-here view) and a title in a library looked and behaved differently:
- **Album tracks:** a thin list with its own in-page preview player, against the library's rows that play and pause from the row.
- **Artist albums:** a list of rows, against the library's tile grid.
- **Cast and seasons:** drawn twice.

The user wants one look everywhere, with Discover previews playing in the same bar and queue as library music.

## What Changes
- **Shared building blocks** (`components/title/`), used by both the library title page and the not-here view:
  - `TitleHeader` (cover, kicker, title, facts, actions with one "⋯");
  - `TrackList` (one row control that plays or pauses, a length, a "Preview" tag, one "⋯", disabled rows marked "No preview");
  - `AlbumGrid` (tiles);
  - `SeasonList` (season pills and episode rows);
  - `CastRow`, which now also takes Discover's cast.
- **The not-here view** is rebuilt from these blocks:
  - Request to add as its main action, plus Play previews and Play trailer;
  - its one "More actions" holds Play/Shuffle previews, Play next, Add to queue, Play trailer and Request to add;
  - an artist's albums are Discover tiles with their "In your library" / "Requested" badges and menus.
- **Previews in the queue:** a Discover preview is a queue entry. It plays in the bottom bar with a plain `<audio>` (no server session, no progress), tagged "Preview", and the queue goes on when it ends. In the panel, "Go to album" opens the Discover album.

## Capabilities
### Modified Capabilities
- `discover`: the not-here view uses the library's blocks; previews go through the queue.
- `play-queue`: preview entries.
- `web-ui`: shared title views.

## Impact
- **Web:** `components/title/*`, `CastRow`, `NotHere`, `pages/title/[ref].tsx`, `QueuePlayer`, `QueuePanel`, `lib/queue.ts`.
- **Tests:** `tests/queue.test.ts`, `tests/e2e/discover.mjs`.
