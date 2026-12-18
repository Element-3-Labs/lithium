## Decisions
- **Where the check runs**: the import side (`acquire/import.rs`), because it has `state.shares` and can tell whether a library file on a network share exists; the engine has no share access. The engine only deletes (`Engine::delete_files`).
- **When**: the engine publishes `download.shared` when a download stops seeding; the monitor runs the check for it. It also runs after an import (sharing may end first) and with the periodic catch-up (`Job::Rss`) for what an event missed.
- **How**: librqbit's `session.delete(id, true)` removes the torrent and its files. The row keeps `state = 'completed'` and gets `files_removed_at`. Nothing re-adds completed downloads (startup resumes only unfinished ones), and resume or recheck find no torrent and do nothing.
- **Guards**: every `imported_files` path of the download must exist; no torrent file may be one of them (a downloads folder inside a library). A hard link has another path: deleting the downloads-folder name leaves the library's.
- **No setting**: the library has the files; a second copy has no use once sharing is over.
