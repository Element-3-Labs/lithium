## Context
The music bar (`lib/music.ts`, `MusicBar`) held one album as its queue. MediaPlayer plays audio in a bar and video full screen.

## Decisions
- **One store, pure steps.** `lib/queue.ts` keeps `{ items, index, paused, repeat, original?, closed?, round? }`.
  - Every change is a pure function (`insertNext`, `append`, `without`, `moved`, `shuffleUpcoming`/`unshuffle`, `afterEnd`, `nextIndex`), unit-tested; the store only applies them.
  - Entries carry a unique `key`, so the same song can be queued twice.
- **The current entry's kind picks the player.** A track plays in the bar, a video in the full-screen MediaPlayer, both from `QueuePlayer`.
  - MediaPlayer gets `onEnded`, which replaces "Up next" with the queue's own repeat logic, and `actions` for the queue's buttons.
  - Repeat one restarts by bumping `round`, which is part of the player's key.
  - Closing a video, or a restored queue, sets `closed`: a small bar shows what's current, with Play.
- **Saved whole.** The queue is saved to `localStorage` (`lithium-queue`) as full entries, not as `{server, id}` refetched on start: 1000 refetches would stall a restart. Entries can be a little stale; the player fetches the item before playing anyway.
- **Playable on the server.** One query per scope returns tracks and videos with their album and artist.
  - **Order:** artist, then album year and title, then track number; or `random()` when shuffling.
  - **Limits:** the caller's visibility and age filters apply, capped at 1000 (`shortcut:` comment).
- **Menus.** The actions are defined once (`ItemMenu.tsx`) and drawn both by a Radix ContextMenu around the item and by a "⋯" dropdown.
  - **Long press:** `lib/longPress.ts` holds the timing (`createLongPress`, unit-tested). Its handlers open the menu by dispatching a `contextmenu` event: at the finger, or anchored to the item for keys.
  - **Short presses:** a short Enter or Space clicks on release, a held one doesn't, and auto-repeat is ignored.
  - **Films and shows:** their actions run on the title page through `?do=play|start|fix`, reusing its handlers. Discover's "Request to add" goes through `?do=request` on the not-here view.
- **Tiles:** their "⋯" shows on hover only and is out of the tab order (`tabIndex=-1`), so grids keep one focus stop per tile. Keyboards and remotes hold OK or use the menu key.

## Risks
- **Big libraries:** a library over 1000 tracks plays a window of it (Shuffle samples 1000).
- **Marking from a tile:** Mark watched from a tile acts on that server's copy only, and the tile updates on its next load.
