## Context
`acquire/import.rs` imports each file with `Shares::copy_in` (network share: chunked writes under a temporary name, then a size check and rename) or `link_or_copy` (hard link, else `std::fs::copy` to `.lithium-part`, then rename). Neither reports progress. The Downloads page refreshes on `download.progress` events.

## Decisions
- **In memory, not in the database.** Progress only matters while the server copies; after a restart the import starts over anyway. `AppState` gets `importing: Mutex<HashMap<i64, (u64, u64)>>` (download id → copied, total). The entry is removed when the import of that download ends, success or failure.
- **A download with several files** (a season) reports the file being copied: copied and size of the current file. Simpler than summing all files up front, and the row already names the folder, not each file.
- **`copy_in` takes a progress callback** `impl Fn(u64)` called after each chunk with the bytes written so far. Its local branch and `link_or_copy`'s fallback switch from a one-shot copy to the same chunked loop (1 MiB chunks), so both report.
- **Events throttled**: `download.progress` at most once a second per copy, so pages refresh without flooding the event stream.
- **API**: two optional fields on the download list item, `import_copied` and `import_size`, only while copying.
- **UI**: the existing "Adding to <folder>" span gains " · {copied} of {size}" via `formatBytes`; the bottom progress bar shows `import_copied / import_size` in `bg-info` while copying (the download bar is full and green otherwise).

## Risks
- A copy that stalls on a dead share leaves the progress frozen; it already ends with an error when the SMB call fails, which clears the entry.
