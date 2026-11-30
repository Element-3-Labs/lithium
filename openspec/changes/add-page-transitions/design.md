## Decisions

### View Transitions through Nuxt
- Nuxt's `experimental.viewTransition: true` wraps each route change in `document.startViewTransition`. The new snapshot is taken after the page's async setup resolves.
- Nuxt skips the transition when the user prefers reduced motion. Lithium's global reduced-motion rule also covers `::view-transition-*`.
- **Alternative considered:** Vue `<Transition>` on `<NuxtPage>`. Rejected: it can't move an element between two pages.

### Only one element is named `poster`
- View transitions fail when two elements share a name, and the home page can show the same item on two shelves.
- `useHeroPoster` holds the id of the item being opened:
  - a tile sets it on click and names its own image `poster`;
  - the detail page names its poster `poster`;
  - on the way back, only the first mounted tile for that id claims the name.
- The name is dropped once the transition has finished.

### Detail data before the page shows
- `pages/items/[id].vue` awaits `load()` in `setup`, so Suspense delays the page.
- To avoid a stuck UI on a slow server, the await is raced against a 400 ms timer. Past that, the page shows its skeleton and fills in as today.
- The poster image (`width=640`) is preloaded and decoded inside the same race.
- `definePageMeta({ key: route => route.fullPath })` gives each item its own page instance, so moving from a show to a season also transitions.

### Telling back from forward
- The plugin `history-navigation.client.ts` compares the history entry's position when the router's guards run with the page we were on. A different position means the back or forward button.
- **Alternative considered:** listening for `popstate`. Rejected: it fired after the router's guards in practice.

### Home and library pages wait too
- Home and library pages use the same 400 ms wait (`settleWithin`). On the way back, their tiles then exist when the new snapshot is taken, and the poster can return to its tile.
- `useArtworkTheme` applies the colours again on mount. The page being left unmounts after the new page's setup, and resets them.

### Timing
- Page cross-fade: 220 ms.
- Poster move: 320 ms, ease-out (`cubic-bezier(.2,.8,.2,1)`).
- Nothing bounces, and the navigation and player are excluded (`view-transition-name: nav`, no animation).

## Risks / Trade-offs

- **Image quality during the move.** The low-resolution tile image is stretched during the move, then replaced by the sharp one. This is accepted: it's 320 ms.
