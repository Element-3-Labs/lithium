## Why

Naming only applies to new downloads. Files already in a library keep whatever names and folders they came with, so the library stays messy on disk.

The owner wants an explicit way to reorganize existing files into the library's naming, with a dry run that shows every change before anything moves. The owner's rule stands: media files are never changed unless they choose so. Organize is that choice, made per library, after seeing the preview.

## What Changes

- **Preview (dry run):** `POST /api/v1/libraries/{id}/organize` plans the moves and stores them as a run; nothing on disk changes. Every identified movie or episode file is listed with its target path from the library's naming:
  - a "move" or "already in place" status, or "skipped" with a reason: not identified, the name is taken, another file wants the same name, or Lithium wouldn't recognise it there;
  - its sidecars (subtitles, `-thumb`, `.nfo` with the same name) follow the new name;
  - a folder's other files (poster, fanart, `tvshow.nfo`…) follow when every video in that folder moves to the same new folder.
- **Apply:** `POST /api/v1/organize/{run}/apply` replays exactly the previewed moves in the background:
  - each file is checked first: unchanged since the preview, and its target still free;
  - files are renamed inside the same library folder, with no copies and nothing overwritten;
  - Lithium's records follow, so watched state, progress and matches stay;
  - folders left empty are removed;
  - scans wait while it runs;
  - a run interrupted by a restart continues.
- **Undo:** `POST /api/v1/organize/{run}/undo` creates a reverse run, previewed and applied the same way.
- `GET /api/v1/organize/{run}` and `GET /api/v1/libraries/{id}/organize` (past runs). Admins only.
- **UI:** "Organize files…" in the library menu opens a dialog:
  - an explanation, then "Preview changes";
  - the changes grouped by status;
  - "Apply N changes" with a confirmation;
  - progress, then Undo.
  - The library card shows "Organizing · N left".

## Capabilities

### New Capabilities
- `library-organize`: previewed, undoable reorganization of a library's files into its naming.

### Modified Capabilities

## Impact

- Migration `0028_organize_runs.sql`.
- New `library/organize.rs`; `library/scan.rs` (holding scans); `acquire/naming.rs` (path parts); `api/organize.rs` (new); `lib.rs` (resume at startup).
- **UI:** `components/OrganizeDialog.vue` (new), `LibraryCard.vue`, `LibraryStatus.vue`.
