## Why
Monitoring a movie, show, album or artist was only possible from the **Monitored** switch on its page, one title at a time. And every action in a list (add to a playlist, mark watched, play, keep offline, fix a match…) worked on one item: doing it for twenty films meant twenty menus.

## What Changes
- **Monitor / Unmonitor in an item's menu** (right-click, long press, ⋯), for server admins, on movies, shows, albums and artists. Same effect as the switch on the title page. On the web UI (every app built on it) and on Apple TV.
- **Select several items** on a library page, on search results, and among an artist's albums or a show's seasons on a title page. A **Select** button, or Ctrl/⌘-click on a tile, starts it; tiles become check boxes; Shift-click ticks a range; Escape or **Done** ends it.
- A bar at the bottom says how many are selected and offers **only the actions that fit all of them**: Play / Play next / Add to queue; Add to playlist…, Add to Favorites, Save for later; Mark watched / unwatched; Monitor / Unmonitor; Keep offline; Refresh metadata; Fix match… (walks the titles one by one). Each says what it did, and what failed.
- Items carry `monitored` (true/false for admins on movies, shows, albums and artists; null otherwise).

## Capabilities
### Modified Capabilities
- `library-browsing`: several items selected at once, with the actions that fit them.
- `monitoring`: Monitor / Unmonitor from an item's menu; items say whether they are monitored.

## Impact
Server `api/items.rs` (`monitored` column), API client regenerated. Web `lib/selection.ts`, `lib/monitoring.ts`, `components/SelectionBar.tsx`, `PosterTile.tsx`, `ItemMenu.tsx`, `MonitorSwitch.tsx`, the library, search and title pages. Apple TV `components/ItemMenu.tsx` (menu only: no selecting on Apple TV, as decided). Website catalog and feature pages. Not included: selecting on Home rows, deleting files.
