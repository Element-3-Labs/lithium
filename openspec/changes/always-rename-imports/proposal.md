## Why
Renaming was a per-library option, and libraries with it off kept release names ("The.Matrix.1999.1080p.BluRay.x264-GRP.mkv"). The owner wants every download named the same way, in every library.

## What Changes
- Imports always name files with the naming templates (the library's, else the server's). **BREAKING**: `rename_imports` is removed from libraries (API and database, migration 0065).
- The library dialog loses "Rename downloaded files" and only says which naming is used. The download plan, destination and organize texts no longer mention renaming being off.
- Fix: "Blu-ray", as Lithium writes it in names, is read back as a Blu-ray source (it was split into "blu" and "ray" and read as WEB-DL).

## Impact
- Server: `acquire/import.rs`, `api/libraries.rs`, `library/mod.rs`, `acquire/release.rs`, migration.
- Web: `LibraryDialog`, `DownloadPlan`, `DownloadDestinationDialog`, `OrganizeDialog`.
- Libraries that had renaming off (on Claudy: Films, Music, Séries TV) name their next downloads with the templates. Files already there don't move.
