## 1. Server
- [x] 1.1 The switch per link (`can_copy`) and the files given to a linked server.
- [x] 1.2 The worker: transfer, naming, filing on the existing title, after a cut or a restart (`linked/copy.rs`).
- [x] 1.3 The admins' routes (`api/linked_copies.rs`), in the activity log. Tests in `tests/it/linked_copies.rs`; the import tests pass unchanged.

## 2. Apps
- [x] 2.1 Web: the button, the dialog, the menus, the Downloads page, the switch.
- [x] 2.2 Apple TV: the button, the menus, the dialog with pause, retry and cancel.
- [ ] 2.3 Apple TV: walked on the simulator.

## 3. Docs and e2e
- [x] 3.1 Website: sharing, music, movies and shows pages, the catalog, the servers guide; PRD and federation architecture.
- [x] 3.2 `apps/web/tests/e2e/linked-servers.mjs`: off, allowed, an album and a film downloaded, kept after the link.
