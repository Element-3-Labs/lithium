## Context
`indexers` has `seed_ratio` and `seed_minutes` (null: global), read by `seeding_done` with "both needed". The global settings are ratio and minutes with "either is enough", and the global card shows presets for them. librqbit 9.1 takes a per-torrent `LimitsConfig` only in `AddTorrentOptions`; there is no setter on a running torrent, and session persistence doesn't save it.

## Decisions
- **Columns**: `seed_both` (NOT NULL DEFAULT 1, so existing rules keep their meaning), `remove_when_done` (null: global), `upload_limit` (KB/s, null or 0: none).
- **Presets need no new state.** Until shared once = (1, 0), For a day = (0, 1440), Always = (0, 0): they mean the same with both or either, because 0 is no limit. "Same as Downloads settings" = both null. The dialog shows Custom for anything else, like the global card.
- **Remove when done** becomes one query: `coalesce(indexers.remove_when_done, <global>)` over a LEFT JOIN, so hand-added downloads follow the global setting.
- **Upload cap**: set in `AddTorrentOptions.ratelimits` whenever Lithium adds or re-adds a torrent (`hand_over`, `recheck`). After the engine starts, and when an indexer's cap changes, Lithium re-adds that indexer's downloads not yet done (not `completed`/`failed`) through `recheck`, which checks their files again. That's the cost the admin accepted to keep a cap reliable.
- The per-indexer cap applies always, not only while "Limit speed" is on: a tracker's rule isn't a time-of-day choice.

## Risks
- Re-adding checks files again: a server with many capped, large seeding downloads spends some minutes hashing after a restart. Only capped trackers' downloads are re-added.
