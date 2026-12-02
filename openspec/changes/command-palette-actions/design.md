# Design

## Context
See proposal.md for why. What exists (`apps/web/src`):

- **The palette:**
  - `lib/commandPalette.ts`: `PaletteItem { id, group, label, hint, icon, poster, server, to, action }`, plus `places`, `actions`, `fuzzyScore`, `filterItems` and the recent titles.
  - `components/CommandPalette.tsx`: the dialog, grouped listbox, title search and keyboard. It refuses to open over the player.
- **Item actions** (`components/ItemMenu.tsx`):
  - `queueActions(load, { shuffle })` and `playlistActions(item, server)`;
  - `useItemActions(item, server, ref)`, a hook built on `useNav`, the `builtins` store and `useServers`;
  - all return `MenuAction { label, icon, onSelect, group }`.
- **The title page** (`pages/title/[ref].tsx`): `resumeOrPlay`, `play(copies, fromStart)`, `playAll` and `shuffleAll`, `nextUp`, `setWatched`, `refreshMetadata`, `setMatchOpen`, `setRatingOpen`, `CastButton`, `DownloadButton` and `download()`.
- **Music** (`lib/queue.ts`): `step`, `setRepeat`, `shuffleQueue`/`unshuffleQueue`, `clearUpcoming`, `queuePanel`, `playerToggle`, `current`.
- **Video player** (`components/MediaPlayer.tsx`): `chooseAudio`, `chooseSubtitle`, `chooseQuality` (`qualities`), `skip`, `next`, `fullscreen`, `openPanel('info')`. Its key handling skips events outside its root.
- **Elsewhere:** `lib/librarySort.ts` `viewParams`. `GET /discover/search` and `RequestDialog`. `setActive`. `GET /profiles` and `pages/profiles.tsx`.
- **Server search** (`api/search.rs`): `item_select` and `item_visible`, top-level only. People live in the `people` table, linked to items through `credits`.

## Decisions
1. **Registered commands.**
   - `paletteCommands = createStore<Record<string, { title: string; items: PaletteItem[] }>>({})`.
   - `usePaletteCommands(key, title, items)` sets `paletteCommands[key]` on every render (cheap: a shallow store set only when the labels change) and deletes it on unmount.
   - `PaletteItem` gains `run?: () => void | Promise<void>` and `shortcut?: string`, and the group type gains a free-form context group.
   - The palette shows the registered groups first, in registration order (title page, then music, then player).
2. **The title page** builds its items from the functions it already has, with the title's name in the labels. Cast: `CastButton` listens to a `castPickerOpen` store (set by the command) and opens its dialog if it is mounted. Download uses `download()`.
3. **Actions on results.**
   - `itemActions(item, server, ref, { navigate, admin, canDownload })`: the body of `useItemActions` as a plain function. `useItemActions` becomes a thin wrapper.
   - Download is added there, so tiles get it too.
   - In the palette, a `subject` state (a result) replaces the list with its actions; → and Tab enter it, and ← and Esc leave it.
4. **Verbs.**
   - `parseVerb(text)` returns `{ verb, rest } | null`, longest verb first, `rest` non-empty.
   - The title search uses `rest`. Each title row becomes "<Verb> <title>", whose `run` picks the action from `itemActions` by intent (`play`, `shuffle`, `queue`, `next`, `resume`, `download`, `open`).
   - `request` searches the catalog instead.
5. **`GET /search/everything`.**
   - **Items:** one query over `items` with `instr(lower(title), q)` and `item_visible`, with no `parent_id` filter.
   - **Ordering:** top-level titles first, then prefix matches, then by title.
   - **`context`:** built from the parent and grandparent (`p.title`, `g.title`, `p.index_number`, `i.index_number`), as `Show · S05E14` or `Artist · Album`. It's computed in Rust from extra selected columns.
   - **People:** `SELECT DISTINCT p.id, p.name … FROM people p JOIN credits c ON c.person_id = p.id JOIN items i ON i.id = c.item_id WHERE instr(lower(p.name), q) AND {visible on i}`, limited, with `photo_url` `/api/v1/people/{id}/photo` when there is a photo.
6. **The player.**
   - `CommandPalette` no longer refuses to open over the player. Its dialog is portaled later than the player, so it stacks above, and Radix and our restore give focus back.
   - `MediaPlayer` (not music-only) registers "Now playing · <title>" commands from its state. `QueuePlayer` registers music commands while the queue is non-empty.
7. **Extras.**
   - `libraryViews(context)`: pure, using `viewParams`.
   - **Requests:** a debounced `GET /discover/search?q=` on the first server where `canRequest`, dropping results already in a library (the response marks them). Choosing one opens `RequestDialog`, rendered by the palette.
   - **Switching:**
     - servers: `setActive(key)` then Home;
     - profiles: `navigate('/profiles?pick=<id>')`, where `profiles.tsx` reads `pick` and opens that profile's PIN step.
   - **Shortcut hints:** set per command where a binding exists (from `playerKeys` and the queue's Q).

## Risks / Trade-offs
- **Registration** re-renders the palette's store when a page's commands change. Mitigation: set only when labels or ids differ.
- **One more request while typing** (`/search/everything`) per server. Mitigation: debounced, small `limit`, and it replaces the old title search in the palette.
- **The palette over the player:** the player's keyboard shortcuts must not fire while the palette has focus. They don't: the player ignores keys from outside its root.
