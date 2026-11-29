# Proposal: add-scan-progress

## Why

A first scan of a large library on a network share takes a minute or more (1,201 files over SMB took 64 s). The UI only showed an indeterminate "Looking through your files…", so the owner thought nothing was happening.

## What Changes

- Scans publish `progress` events: files found once the folders are walked, then the number of files imported, after each batch.
- The library card shows the numbers live ("Found 1,201 files · added 500 so far").

## Non-goals

- Progress during the folder walk itself (the count is known only at its end), ETA estimates.

## Capabilities

### Modified Capabilities
- `library-scanning`: scan events include progress.

## Impact

- `src/library/scan.rs` (events), `apps/server-ui` (useLibraries, LibraryStatus).
