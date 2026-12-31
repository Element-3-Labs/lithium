# Independent visualizers in the full-screen player

## Why
Each style of the full-screen player ("Covers", "Vinyl", "Night drive"…) had its parts in shared files, and the player knew them all by name: a change to one could break another, and ran everybody's tests. The owner also wants people to be able to make their own one day.

## What Changes
- Each style is a visualizer: a folder of its own with its code, stylesheet, pictures and options. None uses another.
- A visualizer uses Lithium only through one small file, `sdk.ts`, which tells it what plays, where the song is, its sound, and where the cover and the words are. A test fails when one reaches around it.
- The slowing and starting sound of "Vinyl" is a feature of that file (`onRecord`), for any visualizer: Pause and Play use it, and must not know "Vinyl".
- The player knows no visualizer by name. On the web, a visualizer loads when it's chosen; the menu finds the folders by itself.
- Lithium's own "Queue", "Audio spectrum" and "Night drive" change the player's controls or use the app's parts: that goes through a second file, `builtin.ts`, which visualizers made by others will never have.
- The Apple TV, which has no web view, has the same arrangement with its own native visualizers.
- Nothing changes for people: same choices, same looks, and what devices remember stays valid.

Not in this change: visualizers made by other people (a sealed frame without the account or the server, installing them, a gallery).

## Capabilities
### Modified Capabilities
- `web-ui`: how the player gets its animations
- `tv-apps`: the same on the Apple TV

## Impact
- `apps/web/src/visualizers/`, `components/player/NowPlaying.tsx`, `styles.css`; `apps/appletv/src/visualizers/`, `components/music/NowPlaying.tsx`; `packages/core/src/noCover.ts` loses the list of animations
- `scripts/vinyl.mjs`, `smoke.mjs`, `drive-car.mjs`, `drive-city.mjs` write into the new folders
- No new dependency, no server work
