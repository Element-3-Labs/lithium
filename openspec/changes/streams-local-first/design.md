# Design

## Context
Visibility is one SQL condition, `library::item_visible` (`unavailable = 0`), used by listing, search, counts and Home. `visible_item` already opens pending titles. `availability` rows carry `state` and `next_check_at`, and the checker takes the oldest `next_check_at` first, within the per-indexer budget. The web knows a library's source (`Library.source`) and an item's stream state (`Item.stream`).

## Goals / Non-Goals
**Goals:** many more titles visible at once, local media first everywhere, streaming offered where it helps, without spending more indexer searches.

**Non-Goals:** budget changes, free-text indexer search, music streams.

## Decisions
- **Pending is visible.** `item_visible` becomes `(unavailable = 0 OR pending first check)`, written as an `EXISTS` on `availability` with `state = 'pending'`. It needs no new column and no migration. This avoids 0047, which another branch holds.
- **Check order needs no change.** `fill_lists` adds titles in list order (trending, popular, …) and the checker orders by `next_check_at, item_id`, so titles inserted in the same second are still checked in list order.
- **On demand at once.** `add_title` spawns a task: match metadata for that item, then run the same check `check_due` runs for one title with `Origin::Direct`, then `record` it. It reuses `accepted` and `record`.
- **Home.** One extra condition, `EXISTS library with source = 'folders'`, in the `available`, `top`, `recent` and `rediscover` queries.
- **Presence.** A new `POST /items/presence` takes the same body as `present` and answers `here | stream | checking | none` per title. `present` keeps its boolean list for older clients, and new clients fall back to it on 404 (as they already fall back to lookups).
- **Search page.** A pure function splits `/search` results by `library.source` and flags provider results by TMDB id. No new endpoint.
- **Play.** `play()` picks among folder copies only; streams play only when no folder copy exists or when chosen in the picker.

## Risks / Trade-offs
- **Pending titles can vanish.** A listed pending title may disappear after its check finds nothing. That's acceptable: it's marked "Checking…".
- **Direct checks count against the budget.** On-demand checks spend budget like Play does, though only one per add.
