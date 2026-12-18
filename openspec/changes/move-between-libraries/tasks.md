## 1. Server
- [x] 1.1 `library/move_title.rs`: plan (own folder, else files with what's named after them), move (rename, else copy, check, remove), undo on failure
- [x] 1.2 Records follow: items, files, artwork paths, imports, wanted, collections, announced titles; albums under the artist there
- [x] 1.3 `POST /api/v1/items/move` (admins), checks of kind and folder; scans held meanwhile
- [x] 1.4 Tests: `tests/it/move_titles.rs`

## 2. Web UI
- [x] 2.1 `MoveDialog` and `lib/moveTitles.ts` (where titles can move), with unit tests
- [x] 2.2 "Move to library…" in the tile menu, the title page's menu and the selection bar

## 3. Website
- [x] 3.1 Catalog entry "Move between libraries" and a point on the library feature page

## 4. E2E
- [x] 4.1 `apps/web/tests/e2e/move-library.mjs`: Heat moved from its menu with the keyboard, two films from the selection bar
