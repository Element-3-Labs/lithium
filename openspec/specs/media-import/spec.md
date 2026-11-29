# media-import Specification

## Purpose
TBD - created by archiving change add-import-rename. Update Purpose after archive.

## Requirements

### Requirement: Import finished downloads
When a download linked to a wanted entry finishes, Lithium SHALL import it into the entry's library:
- the largest video file for a movie;
- each video file matching a targeted episode for a show;
- matching subtitles in both cases.

Lithium SHALL hard-link files when possible and copy them otherwise. It SHALL never move or change the downloaded files.

After the import, the library SHALL be rescanned, and the new item matched by the wanted entry's provider id.

#### Scenario: Movie imported while seeding
- **WHEN** a linked movie download finishes
- **THEN** the video appears in the movies library under `Title (Year)/`, the download keeps seeding from the unchanged source, and the wanted movie becomes available

#### Scenario: Season pack
- **WHEN** a season pack with three episodes finishes
- **THEN** each episode is imported under `Show/Season 01/` and matched to its episode

### Requirement: Never overwrite
Import SHALL never overwrite an existing file. A file with the same name and size counts as already imported. Otherwise, a numbered suffix SHALL be added.

#### Scenario: Name taken
- **WHEN** the destination already holds a different file with the same name
- **THEN** the import is saved with a ` (2)` suffix, and the existing file is untouched

### Requirement: Optional renaming
A library MAY enable "Rename imported files". The movie and episode templates then name imported files. Files already in the library SHALL never be renamed.

#### Scenario: Plex-style name
- **WHEN** renaming is on and `Breaking.Bad.S01E02.720p.HDTV.x264.mkv` is imported
- **THEN** it is saved as `Breaking Bad - S01E02 - Cat's in the Bag - HDTV 720p.mkv`

### Requirement: Safe upgrades
By default, an upgrade SHALL be added next to the older file. When a library enables "Remove the older version after an upgrade", Lithium SHALL delete an older file only if Lithium imported it and its size and modification time are unchanged.

#### Scenario: Owner's file kept
- **WHEN** an upgrade is imported for a movie whose older file the owner added
- **THEN** the older file stays, even with the option on

### Requirement: Import status
Downloads SHALL report when they were imported, or why the import failed. `POST /api/v1/downloads/{id}/import` SHALL retry a failed import.

#### Scenario: Retry
- **WHEN** an import failed because the library folder was not writable, and the owner fixes it and retries
- **THEN** the files are imported
