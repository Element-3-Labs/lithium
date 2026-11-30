## Decisions

### A run is the preview
- `organize_runs` holds the planned entries as JSON. Each entry has:
  - its kind (video, sidecar or folder file), `from` and `to` (absolute paths), and the file's size and mtime at preview;
  - a status (move, in place, skipped, done, failed, undone) and a reason.
- Apply replays the entries and nothing else.
- Undo is a new run with reversed entries, so it gets its own preview and checks.

### Targets
- **Naming:** from the library's templates (or the server's), filled from the item: title, year, ids, season, the episode and its title. The quality and edition come from the current file name.
- **Paths:** `naming::library_parts` gives the folders and the stem. The file keeps its extension.
- **Folders:** an existing folder that differs only in case is reused.
- **Recognition:** a target the scanner wouldn't recognise (`naming::recognized`) is skipped, so organizing never makes a title vanish.
- **Within one library folder:** moves stay inside their library folder, so `rename()` is atomic.

### Safety checks at apply
- **Source:** it must exist with the size and mtime seen at preview; otherwise "changed since the preview".
- **Target:** it must not exist. The exception is the same file (same device and inode): a case-only rename on case-insensitive disks.
- **No copying:** a failed rename marks the entry failed, and nothing is copied.
- **Records:** after each rename, one transaction updates `media_files`, `imported_files` and `written_files`. The rescan afterwards refreshes local artwork paths.
- **Empty folders:** they are removed walking up from each source folder, stopping at the library folder. Only `remove_dir` is used, which fails on a non-empty folder.

### Scans are held
- `Scanner::hold(library)` waits for a running scan, then claims the library's job slot. Scan requests in the meantime are deferred.
- Dropping the hold runs a scan.
- This matters because a scan during the moves would see "new" files and lose items' watched state.

### Resume
- At startup, runs still marked "applying" continue.
- An entry whose source is gone and whose target holds a file of the recorded size counts as done; its records are updated again, which is harmless.
