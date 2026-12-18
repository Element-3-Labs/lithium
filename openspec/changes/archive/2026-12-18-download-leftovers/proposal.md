## Why
Downloads removed from the list while keeping their files (Remove…, Remove completed, Remove finished downloads before the copy cleanup) left their files in the downloads folder, tracked by nothing. The folder should only hold what's still downloading or sharing.

## What Changes
- **Leftovers**: files in the downloads folder that belong to no download Lithium knows (not a file of any torrent in the engine, and not under the name of any listed download).
- A leftover that is **in a library** (the same file as an imported library file, through a hard link, or an identical copy of one) is deleted on its own by the periodic check, like a download's copy once done sharing.
- The other leftovers are **listed on the Downloads page**: "N files (size) in the downloads folder belong to no download. Review…". The dialog lists them, all checked, and deletes the ones kept checked. Nothing unknown is deleted without that.
- Folders left empty are removed.

## Capabilities
### Modified Capabilities
- `downloads`: Download control: leftovers in the downloads folder.

## Impact
- Server: `acquire/torrents.rs` (finding leftovers, deleting them), `acquire/import.rs` (which are in a library), `acquire/monitor.rs` (the periodic check), `api/downloads.rs` (`GET/DELETE /downloads/leftovers`).
- Web: the Downloads page (the notice and the dialog). Apple TV has no Downloads page.
- Website: the docs.
