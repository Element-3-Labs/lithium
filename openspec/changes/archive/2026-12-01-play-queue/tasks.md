## 1. Server
- [x] 1.1 `GET /items/{id}/playable` and `/libraries/{id}/playable` (`shuffle`), with album and artist, visible only, capped at 1000
- [x] 1.2 Integration test: artist and album order, the whole library, shuffle keeps the set, no access gives 404

## 2. Queue
- [x] 2.1 `lib/queue.ts` replaces `lib/music.ts`: entries, pure steps, store actions, persistence
- [x] 2.2 `QueuePlayer`: tracks in the bar, videos full screen, a put-away bar, Q opens the panel; MediaPlayer `onEnded`/`actions`
- [x] 2.3 `QueuePanel`: play, drag and drop, Move up/down, Alt+↑/↓, remove, select and remove, Clear up next, Shuffle/Unshuffle, Repeat
- [x] 2.4 Unit tests for every step, repeat, shuffle and restore

## 3. Menus
- [x] 3.1 `lib/longPress.ts` (touch, Enter/Space/OK held, ContextMenu, Shift+F10) with unit tests
- [x] 3.2 `ItemMenu`: shared actions as a context menu and a "⋯"; on PosterTile, DiscoverTile, album rows and queue rows
- [x] 3.3 Title pages run tile actions (`?do=`); NotHere opens Request to add; one "More actions" in the title header
- [x] 3.4 Play and Shuffle on artist, album, music and "other" library pages

## 4. Checks
- [x] 4.1 e2e `queue.mjs` (Chrome, WebKit); `music.mjs`, `discover.mjs` and `requests.mjs` (Chrome)
