## Why

The Apple TV app should look and behave like the web UI in TV mode, 1-for-1. Today it has its own colours, a plain stack of screens and none of the web's shell or effects. This first phase lays the ground the later phases build on: one source for design tokens, the shell, and the effects every screen uses.

## What Changes

- `packages/tokens` becomes a real package (`@lithium/tokens`): DESIGN.md's colours, type scale, radii, spacing, component sizes, motion durations and the TV scale of 1.5. A web test checks `styles.css` against it (the web keeps its CSS).
- An OKLab `mixOklab` helper in `@lithium/tokens` computes the web's `color-mix(in oklab, …)` surface steps from an artwork ground.
- The sidebar's `arrange` and `moved` move from the web into `@lithium/core`; the web imports them from there.
- The Apple TV app gets the web's `Default` layout in TV mode: the 14.5rem sidebar (wordmark, Explore row, Home / libraries / Playlists in the person's order, the user menu without any server administration), the main column capped at 1600 and "← Back" on every page but Home.
- Effects: the focus backdrop with its cross-fade, glow and grain; the artwork theme (ground, surface, raised, border) easing over 200 ms; PosterTile and Row as on the web; skeletons; page cross-fades; the navigation tick.
- Native dependencies: expo-image, expo-linear-gradient, react-native-svg with lucide-react-native, react-native-reanimated, expo-font, expo-audio.
- A parity e2e script captures the web in TV mode and the simulator side by side.

## Capabilities

### New Capabilities

### Modified Capabilities
- `tv-apps`: the Apple TV app's shell, tokens and effects match the web UI's TV mode; TV apps contain no server administration.

## Impact

- New package `@lithium/tokens`; `@lithium/core` gains `sidebar`.
- `apps/web`: imports only (`lib/sidebar.ts` re-exports from core), a token test.
- `apps/appletv`: new native dependencies, new shell, components and placeholder routes.
- `apps/web/tests/e2e`: `appletv.mjs` updated for the shell, new `appletv-parity.mjs`.
