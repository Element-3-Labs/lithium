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

### Timing
- Page cross-fade: 220 ms.
- Poster move: 320 ms, ease-out (`cubic-bezier(.2,.8,.2,1)`).
- Nothing bounces, and the navigation and player are excluded (`view-transition-name: nav`, no animation).

## Risks / Trade-offs

- **Image quality during the move.** The low-resolution tile image is stretched during the move, then replaced by the sharp one. This is accepted: it's 320 ms.
