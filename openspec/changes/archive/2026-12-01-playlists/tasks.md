## 1. Server
- [x] 1.1 Migration `0039_playlists.sql`: playlists, playlist_items, playlist_members (also the columns later changes use: kind, rules, on_home)
- [x] 1.2 `api/playlists.rs`: list, create, get, update, delete, my settings, add (expanding containers, kinds, duplicates), remove, reorder (hidden entries keep places), playable, candidates, members; `playlist.changed` events
- [x] 1.3 Integration test `tests/it/playlists.rs` and unit test for roles and kinds

## 2. Web
- [x] 2.1 `lib/playlists.ts` (store, roles, kinds), `useDragReorder` shared with the queue panel
- [x] 2.2 Sidebar section, Playlists page, playlist page (share, edit details, leave, delete, drag, remove)
- [x] 2.3 "Add to playlist…" in item menus, "Save" in the queue panel; movies and episodes in the queue
- [x] 2.4 Unit tests `tests/playlists.test.ts`, e2e `tests/e2e/playlists.mjs`
