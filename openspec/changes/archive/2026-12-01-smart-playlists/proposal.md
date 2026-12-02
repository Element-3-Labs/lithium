## Why
Some playlists are better described than built: "unwatched films", "jazz from the 70s", "added this month, under two hours". They should fill and refresh themselves.

## What Changes
- **Smart playlists**: a playlist can be defined by rules instead of what people add: kinds; library; genre; year range; added in the last N days; not watched yet; minimum rating; maximum length; order (newest added, title, year, rating, random) and how many (at most 500).
- Their contents are worked out each time they're read, for each person as they may see the media. Adding, removing and reordering are refused (`409`); people with the Edit role change the rules.
- **Rule editor** with a live "N titles match" and the first titles; a smart playlist's page shows its rules as chips and "Edit rules…".
- **New API**: `rules` on `POST /playlists`, `PATCH /playlists/{id}` and in summaries; `POST /playlists/smart/preview`.
- Fix: an entry's own time is `entry_added_at` (it clashed with the item's `added_at`).

## Capabilities

### Modified Capabilities
- `playlists`: smart playlists.

## Impact
`api/playlists.rs` (rules, SQL with bound values), `api/items.rs` (rating and length expressions shared); web `RuleEditor`, Playlists page, playlist page.
