# Design

## Context
`search_all` (api/indexers.rs) is the one place every release search goes through (monitor, wanted manual search, Settings search, streaming availability). It already filters indexers by an `only` id list (streaming libraries' `indexer_ids`) and by language, before spending budget. Wanted entries always belong to a library (`wanted.library_id`), and `WANTED_FROM` already joins `libraries`.

## Goals / Non-Goals
**Goals:** both filters in `search_all`; no extra query per search; existing setups unchanged (empty media, null indexer list).
**Non-Goals:** reworking Torznab `categories`.

## Decisions
- **Media types as a JSON list on the indexer** (`movie|show|album`), like `languages`: empty = all. Uses the search's existing `kind`. Alternative: derive from Torznab categories — rejected: sites (Cardigann) map categories per definition, and the UI would have to explain category ids.
- **Reuse `libraries.indexer_ids` for folder libraries** rather than a new table: same meaning, same validation (`check_indexer_ids`), same picker UI. The wanted row carries `l.indexer_ids`, passed as `only`.
- **Filter order**: library list, media type, language, then budget — no budget spent on skipped indexers.
- **UI**: the streaming library's indexer picker becomes a shared component used for folder libraries that allow downloads; for folder libraries it doesn't grey out indexers that forbid streaming.

## Risks / Trade-offs
- [A library chooses only indexers not used for its type → nothing is ever found] → the picker flags "(not used for music)" and warns when no chosen indexer can serve the library.
- [Deleted indexer left in a library's list] → ids no longer present simply match nothing; the warning shows if none remain.

## Migration Plan
`ALTER TABLE indexers ADD COLUMN media TEXT NOT NULL DEFAULT '[]'`. Rollback: column ignored by older binaries.
