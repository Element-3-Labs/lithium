## Why

Opening a movie or show swaps pages abruptly:
- the detail page first renders a skeleton, then pops in when its data arrives;
- the poster you selected disappears and reappears elsewhere.

A Plex-like UI moves the selected poster into the detail page, so you can see where you went.

## What Changes

- **Cross-fade between pages.** Page changes use the browser's View Transitions API (Nuxt `experimental.viewTransition`): a short cross-fade of the content, while the navigation stays put.
- **The poster moves into the detail page.**
  - The selected poster tile grows into the detail page's poster.
  - Going back, the detail poster shrinks into the tile it came from, when that tile is on the page.
  - The same happens for season and episode rows.
- **No more skeleton flash.**
  - The detail page fetches its data before the transition finishes, so the new page appears complete. It falls back to the skeleton if the fetch takes longer than about 400 ms.
  - The poster image is decoded before it is shown.
- **Accessibility:**
  - With `prefers-reduced-motion`, there is no animation: pages switch instantly, as today.
  - Focus goes to the new page's heading, so D-pad and keyboard users land on the page.
- **Fallback:** browsers without view transitions behave as today.

## Capabilities

### New Capabilities

### Modified Capabilities
- `web-ui`: page transitions.

## Impact

- `nuxt.config.ts`
- `assets/css/main.css`: transition timing and the reduced-motion rule
- a new composable `useHeroPoster.ts`
- `PosterTile.vue`
- `pages/items/[id].vue`: data fetched before the page shows, and the poster's transition name
