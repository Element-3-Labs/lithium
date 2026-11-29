## Why

Lithium now grabs releases for wanted movies and episodes, but finished downloads stay in the downloads folder. The library never sees them, so the wanted status never becomes *available*. PRD FR-7 asks for completed downloads to be imported into libraries, and optionally renamed and upgraded, without breaking seeding or touching the owner's existing files.

## What Changes

- **Automatic import.** When a download linked to a wanted entry finishes, its files are imported into that entry's library:
  - the movie's largest video file, or each video file matching a wanted episode;
  - subtitle files with the same base name come along.
- **Seeding is never broken.** Files are hard-linked when the library is on the same disk, and copied otherwise. The source is never moved, renamed or changed.
- **Where files go:**
  - into the folder the movie or show already uses in the library;
  - otherwise into `Title (Year)/` for movies, and `Title/Season NN/` for shows, under the library's first folder;
  - an existing file of the same name is never overwritten.
- **Renaming is opt-in per library** ("Rename imported files"). Names follow templates whose defaults are Plex-style; the templates can be changed under Advanced in Settings → Downloads. Only files Lithium imports are named this way. Files already in the library are never renamed.
- **Upgrades:**
  - by default, an upgrade is added next to the older file;
  - a per-library opt-in ("Remove the older version after an upgrade") deletes the older file only if Lithium imported it and it is unchanged (same size and modification time);
  - the owner's own files are never removed.
- **Ledger.** Imported files are recorded (`imported_files`).
- **After an import,** the library is rescanned and the new item is matched by its known provider id, with no title search.
- **Status.** Downloads report `imported_at` or `import_error`. Failed imports can be retried, and the wanted status counts a download as *downloading* only until it is imported.

Non-goals:
- importing downloads that aren't linked to a wanted entry;
- renaming or reorganising existing library files;
- Usenet.

## Capabilities

### New Capabilities
- `media-import`: importing finished downloads into libraries, renaming, upgrades and the imported-files ledger.

### Modified Capabilities
- `monitoring`: a download covers its target until it is imported.

## Impact

- Migration 0021:
  - `imported_files`;
  - `downloads.imported_at` and `import_error`;
  - `libraries.rename_imports` and `replace_upgrades`;
  - two template settings.
- New `acquire::import`. The monitor queue gains import jobs (on `download.completed`, at startup and on each RSS tick). `Engine::files`.
- API:
  - `POST /downloads/{id}/import`;
  - library fields;
  - templates in `/settings/downloads`.
- UI:
  - the Downloads page shows the import status, with Retry;
  - LibraryDialog gets the two toggles;
  - Settings → Downloads gets the templates (Advanced).
