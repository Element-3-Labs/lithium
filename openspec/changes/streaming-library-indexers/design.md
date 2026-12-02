# Design

## Context

Every streaming search goes through `acquire/availability.rs::accepted`: the background checks, Play (`api/stream_items.rs`) and Keep a copy. It calls `api/indexers.rs::search_all` over every enabled indexer. RSS titles come from `acquire/catalog.rs::from_releases`, called by the monitor with the releases of every indexer. `check_due` stops when `any_indexer_free` finds no enabled indexer within its budget.

## Decisions

1. **Storage: `libraries.indexer_ids TEXT NULL`, a JSON array.** NULL means all indexers. Removing an indexer runs `json_remove` over the libraries that list it, in the same transaction as the delete.
   *Alternative:* a join table. It means more queries for a short list that's always read whole.
2. **`search_all(state, query, origin, only: Option<&[i64]>)`.** The filter applies to the enabled-indexers query, before budgets are spent, so an indexer outside the list costs nothing. Existing callers pass `None`.
3. **Availability per library.** `Due` gains its library's `indexer_ids`, and `accepted` passes them on.
   - `check_due` asks "any indexer free" per title's library: it skips that title, and keeps checking titles from other libraries, instead of stopping the run.
   - A title whose library has nothing to search isn't checked, and gains no miss.
4. **RSS:** `from_releases` loads each streaming library's `indexer_ids`, and a library only takes releases whose `indexer_id` is in its list (or all).
5. **UI:** in `LibraryDialog`'s streaming fieldset, an "Indexers" group:
   - a radio pair, "All indexers" or "Only these";
   - "Only these" shows a checkbox per indexer (name and kind), all real `<input>`s, so a D-pad works;
   - an empty selection shows the note "This library has no indexer to search", and saving still works (spec: it searches nothing).

## Risks / Trade-offs

- **[A library limited to a disabled indexer looks broken]** → The dialog lists disabled indexers as "(off)". The checks treat it like an empty list, with no misses.
