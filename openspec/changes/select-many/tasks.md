## 1. Server
- [x] 1.1 `Item.monitored` in `api/items.rs`, for admins on movies, shows, albums and artists
- [x] 1.2 Test in `tests/it/monitoring.rs`; API client regenerated

## 2. Web
- [x] 2.1 `lib/monitoring.ts` (shared with `MonitorSwitch`) and Monitor / Unmonitor in `ItemMenu.tsx`
- [x] 2.2 `lib/selection.ts` (selection, Shift ranges, which actions fit) with unit tests
- [x] 2.3 `SelectionBar.tsx` and check boxes on `PosterTile.tsx`
- [x] 2.4 Select on the library page, search results and a title page's albums or seasons

## 3. Apple TV
- [x] 3.1 Monitor / Unmonitor in `components/ItemMenu.tsx` (menu only)

## 4. Tests
- [x] 4.1 e2e `apps/web/tests/e2e/select-many.mjs`: menu Monitor/Unmonitor, keyboard and Shift range, Mark watched, Add to playlist, Monitor two artists, search Add to queue, artist's albums Play, Fix match walk, no admin actions for Rita
- [x] 4.2 e2e `library`, `title-actions`, `later`, `playlists`, `queue`, `media-info`, `back-history`, `search-people` still pass

## 5. Website and release
- [x] 5.1 Catalog entry "Select several" and points on the libraries and requests pages
- [ ] 5.2 Changelog lines at the next release
