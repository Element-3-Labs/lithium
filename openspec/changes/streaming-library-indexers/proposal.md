# Proposal

## Why

A streaming library searches every enabled indexer. Admins want each streaming library to use only some of them: for example a site they trust for one kind of content, or to keep a slow or noisy feed out of a library (PRD G4, FR-6).

## What Changes

- **A streaming library's indexer setting:** "All indexers" (the default; it includes indexers added later), or a chosen list of sites and feeds.
- **What it limits:**
  - the availability checks that find a title's release;
  - the searches when a title is played or a copy is kept;
  - titles added from RSS: only releases from the chosen indexers add titles to that library.
- **The background checks of a library rest** when none of its indexers is free (enabled and within its search budget). Other libraries keep going.
- **API:** libraries gain `indexer_ids` (null: all) on create, update and read. Every id must be an existing indexer.
- **Web:** the library dialog's streaming section gets an "Indexers" choice: All, or checkboxes per indexer. It works with a D-pad.
- **When a chosen indexer is removed,** it leaves the list. If the list ends up empty, the library searches nothing, and its dialog says so.

## Non-goals

- Indexer choice for folder libraries (their searches belong to Wanted and monitoring).
- Per-title indexer choice.
- Ordering indexers per library (indexer priority stays global).

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `libraries`: streaming libraries choose the indexers their titles come from.

## Impact

- **Server:**
  - a migration adds `libraries.indexer_ids`;
  - `api/libraries.rs`: create, update, read and validation;
  - `api/indexers.rs`: `search_all` takes an optional set of indexer ids;
  - `acquire/availability.rs`: the title's library limits the search, and "any indexer free" is per library;
  - `acquire/catalog.rs::from_releases`: a library only takes releases from its indexers;
  - removing an indexer drops it from every library's list.
- **API client:** regenerated.
- **Web:** `components/LibraryDialog.tsx`.
