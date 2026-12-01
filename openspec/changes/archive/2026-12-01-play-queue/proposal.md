## Why
Music played one album at a time, with no way to play an artist or a library, line up what comes next, or edit what plays. Video clips couldn't be queued at all, and the only way to act on a tile was to open it.

## What Changes
- **A play queue** for music and videos:
  - Play and Shuffle at every level: an artist, an album, a music library or an "other" library;
  - Play next and Add to queue;
  - a queue panel on the right: play any entry, reorder it (drag and drop, Move up/down buttons, Alt+↑/↓), remove one or several, Clear up next;
  - Repeat off / all / one, and Shuffle the queue with Unshuffle;
  - a queue can mix music and videos: tracks play in the bottom bar, videos full screen, and the queue goes on;
  - the queue is kept on this device and comes back after a restart, put away and paused.
- **New API:** `GET /items/{id}/playable` and `GET /libraries/{id}/playable` (`?shuffle=true`), at most 1000 items.
- **Item menus**, the same actions behind one "⋯" and a context menu. They open by right-click, a 500 ms long press (touch, or Enter, Space or a remote's OK held), the ContextMenu key and Shift+F10.
  - **Music and videos:** Play, Shuffle, Play next, Add to queue, Go to album / artist.
  - **Films and shows:** Play / Resume, Play from the beginning, Mark watched / unwatched, Go to season / show, Fix match.
  - **Discover tiles:** Open, Request to add.
  - **Title header:** a single "More actions" merges queueing with the admin's info tools.
- **Not in this change:** Save as playlist and Add to playlist come with the `playlists` change.

## Capabilities
### New Capabilities
- `play-queue`: the queue, its actions and panel, repeat and shuffle, persistence, mixed music and video.
### Modified Capabilities
- `web-ui`: the music bar becomes the queue player; item menus and long press; one "⋯" per place.
- `library-browsing`: the playable endpoints.

## Impact
- **Server:** `api/items.rs`, `api/mod.rs`, `tests/it/playable.rs`.
- **Web:**
  - `lib/queue.ts` (was `lib/music.ts`) and `lib/longPress.ts`;
  - `components/{QueuePlayer,QueuePanel,ItemMenu,ui/context-menu}.tsx`;
  - `MediaPlayer`/`Controls` (`onEnded`, `actions`), `PosterTile`, `DiscoverTile`, `NotHere`;
  - the title and library pages, and `layouts/Default.tsx`.
