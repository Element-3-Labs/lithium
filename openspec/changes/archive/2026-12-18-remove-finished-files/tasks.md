## 1. Pause

- [x] 1.1 `pause` skips the engine for a torrent already paused (queue) or not added yet, and `hand_over` pauses one paused meanwhile
- [x] 1.2 `resume_download` skips the engine for a live torrent; `pause_all` / `resume_all` go on past a failure
- [x] 1.3 Server test: Pause all and Resume all with a download waiting its turn (`downloads::runs_only_so_many_downloads_at_once_in_queue_order`)

## 2. Remove completed

- [x] 2.1 `remove_finished` deletes the downloads' files, never a library's file in the downloads folder
- [x] 2.2 The dialog and message say so; docs updated
- [x] 2.3 Server test `downloads::removing_finished_downloads_deletes_their_files_but_never_a_librarys`; e2e `remove-completed.mjs` updated
