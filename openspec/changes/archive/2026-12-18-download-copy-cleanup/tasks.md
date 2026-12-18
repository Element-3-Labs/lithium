## 1. Server
- [x] 1.1 Migration: `downloads.files_removed_at`; `Download.files_removed`
- [x] 1.2 `download.shared` event when a download stops seeding; `Engine::delete_files`
- [x] 1.3 `import::remove_download_copy` (the checks) run on the event, after an import and in the catch-up
- [x] 1.4 Server tests: removed once shared and imported; kept when a library file is gone, or not imported
- [x] 1.5 Regenerate the API client

## 2. Web
- [x] 2.1 Downloads page: the mark; no Play, Resume or Check files again for it
- [x] 2.2 Help texts in the Downloads settings and the indexer dialog

## 3. Website and tests
- [x] 3.1 Website: the downloads feature page and the docs
- [x] 3.2 e2e `apps/web/tests/e2e/grab.mjs`: a download whose copy was removed shows the mark and offers no Play, Resume or Check files again
