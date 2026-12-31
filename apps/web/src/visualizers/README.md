# Visualizers

What the full-screen player shows in the cover's place and behind it. Each is a folder of its own: its code, its stylesheet,
its pictures and its options. The player knows none of them by name.

## Make one
1. Copy a folder (`waves` is a scene behind the covers, `vinyl` also draws the cover) and give it a new name.
2. `manifest.ts` says what's known before it's loaded: an `id` which never changes, its name, its place in the menu, its
   switches, and whether this device can draw it. The menu finds it by itself.
3. `view.tsx` gives back what it draws. All of it is optional: the player does the rest.
   - `Scene`: behind the whole player, one for all songs. Without it, the blurred cover.
   - `Cover`: each song's cover. The player slides them and lets people swipe. `empty`: nothing there.
   - `Frame`, around the covers; `Backdrop`, behind a song without one; `ignoresCovers`; `hides`, a button to look at the scene alone.
4. Add its e2e script and its line in `tests/e2e/lib/areas.mjs`: a change in the folder then runs that script only.

## The rules
- Import only from `../sdk`, your own folder and packages (`fence.test.ts` checks it). `sdk.ts` says all that you're told: the
  song, whether it plays, where it is, its sound, and where the cover and the words are.
- Nothing runs while `playing` is false, once at rest, nor under reduced motion.
- White words must stay readable over it (7:1), and it must work on a TV.
- Can't draw? Call `onFail`: the covers show instead.

`builtin.ts` is for Lithium's own only (`queue`, `spectrum`, `night-drive`): it changes the player's controls or uses the app's parts.

## Later: made by other people
Not built yet. Their code would run in a sealed frame, without the account or the server, and `Stage` would reach it as messages. So
what's in `Stage` stays plain data; `sound` is the exception, to be sent as numbers (bands, bass, drums), as are `room` and `text` (rectangles).
The Apple TV has no web view: such visualizers can't run there. Its own are native, arranged the same way in `apps/appletv/src/visualizers`.
