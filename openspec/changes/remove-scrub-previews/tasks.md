# Tasks

## 1. Server

- [x] 1.1 `analysis.rs`: the job only reads media info ("Reading files"; `left` counts unread files). Sheet making, the prioritized queue and orphan sweeping go. `remove_old_previews` deletes `<data_dir>/thumbnails` at start (`lib.rs`, in the background). Verify: unit test `old_previews_are_deleted`; `stats::` integration test of the waiting job.
- [x] 1.2 The thumbnails endpoints (`api/files.rs`, `api/mod.rs`), the `no_thumbnails` attention item (`api/stats.rs`), and the backup part and restore folder (`backup/mod.rs`, `backup/restore.rs`) go. Migration `0085_drop_thumbnails.sql`. `tests/it/thumbnails.rs` is removed. Regenerate the API client. Verify: `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`.

## 2. Clients

- [x] 2.1 Web: `Scrubber.tsx` shows only the time; `Controls`/`MediaPlayer` stop passing `fileId`. Backup settings, the restore dialog, `lib/backups.ts`, the overview's attention list and `serverAbout` storage labels lose the thumbnails entries. Verify: `pnpm typecheck && pnpm test`.
- [x] 2.2 Apple TV: `Scrubber.tsx`, `Controls.tsx` and `app/play/[file].tsx` the same; core's `ThumbnailLayout` and `tileAt` go. Verify: `pnpm typecheck && pnpm test`.

## 3. Docs

- [x] 3.1 `apps/site/src/content/docs/install.md`, the TV shows page (`apps/site/src/content/media/shows.yaml`), `apps/site/scripts/screenshots.mjs`, `apps/appletv/README.md`.

## 4. End to end

- [x] 4.1 `apps/web/tests/e2e/player.mjs`: hovering the seek bar shows the time and no picture. `apps/web/tests/e2e/jobs.mjs`: a file whose media info is cleared makes "Reading files" wait behind the film playing. Verify: `node tests/e2e/run.mjs player jobs` in Chrome.
