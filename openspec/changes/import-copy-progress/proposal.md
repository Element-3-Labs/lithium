## Why
After a download finishes, the server copies it into the library folder. Onto a network share that copy can take minutes (6.7 GB took about 4 minutes), and it is written under a hidden temporary name until it is complete. Meanwhile the library folder looks empty and the Downloads page only says "Adding to …", so owners think the import failed.

## What Changes
- While an import copies a file, the server keeps its progress in memory: bytes copied and bytes in all, per download.
- `GET /api/v1/downloads` gives each download being copied an `import_copied` and `import_size` (absent otherwise), and the server publishes `download.progress` about once a second during the copy so open pages refresh.
- Copies onto network shares and plain local copies (when a hard link isn't possible) both report progress. A hard link is instant and reports nothing.
- The Downloads page row reads "Adding to <folder> · 3.1 GB of 6.7 GB", and its bottom bar fills with the copy's progress in the info colour.

## Impact
- Server: `share/mod.rs` (`copy_in` reports progress), `acquire/import.rs` (local copy in chunks, progress map), `AppState` (the map), `acquire/torrents.rs` (download list fields), tests.
- Web: `pages/server/[key]/downloads.tsx`; API client regenerated.
