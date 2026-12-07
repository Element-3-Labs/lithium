# Proposal

## Why

The homepage now has one light: the warm amber glow around the hero screenshot. The blurred posters along the page's sides were a second, many-coloured light that no longer matches.

## What Changes

- **Warm pools along the sides:** the side decoration keeps its places and its parallax, but each blurred poster becomes a round pool of the hero's amber glow, turning and breathing on its own beat. The posters (`assets/posters`) and their helper (`lib/posterBlobs.ts`) go.
- **Film grain:** a fine grain over both the hero glow and the side pools, faded out with them.
- **Under the header:** a faint pool of the same glow sits under the floating header on every page, fixed, behind the content.
- The glow becomes a shared `.glow` class, with `.grain` beside it.

## Capabilities

### Modified Capabilities
- `website`: the homepage's side decoration and the hero glow.

## Impact

- `apps/site`: `layouts/Base.astro`, `components/SideMedia.astro`, `styles/site.css`, `pages/index.astro`; `lib/posterBlobs.ts` and `assets/posters/` removed.
