## Why

The Downloads page says which library a download goes to, but not where in it: an admin can't tell the folder or the names its files will get until they're imported, nor whether the library renames them.

## What Changes

- New `GET /api/v1/downloads/{id}/destination`: each media file's path below its library folder, as the import will name it, and whether the library renames downloads. It works before the download finishes, once its files are known.
- The import computes its layout once, shared by this preview and the import itself.
- Downloads page: each download going to a library shows its folder there ("Goes to Séries TV / Breaking Bad/Season 01"), and a files button lists every file's path.

## Capabilities

### New Capabilities

### Modified Capabilities
- `media-downloads`: where a download's files will be stored, shown before the import.

## Impact

`acquire/import.rs`, `api/downloads.rs`, `api/mod.rs`, `tests/it/monitoring.rs`; the web Downloads page and a `DownloadPlan` component; the generated API client.
