# Tasks

## 1. Server

- [ ] 1.1 Migration (library options, remote URLs, written_files, artwork_state); compression in `images::store`; storage per mode in apply; `none` served on demand with an LRU; tests
- [ ] 1.2 Changing mode, quality or NFO writing: write check, background migration job with progress, resumable; NFO writing; tests incl. user-edited files never touched

## 2. UI, docs and checks

- [ ] 2.1 LibraryDialog "Artwork and info" with confirmation; status "Moving artwork"; README; all checks; e2e
