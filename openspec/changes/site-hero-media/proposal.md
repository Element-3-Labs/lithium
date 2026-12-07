# Proposal

## Why

The hero's network drawing sits on a flat dark background. The blurred posters along the page's sides give the rest of the homepage soft colour; the hero, the first thing a visitor sees, deserves the same warmth, bigger.

## What Changes

- **A colour wash behind the hero:** three huge, very blurry posters (the same treatment as the side posters) melt into one soft gradient behind the headline and the network drawing: cool at the top corners, warm in the middle.
- **Slow drift:** each one wanders a few rem on its own long loop. It stays still for reduced motion.
- **Every width:** on phones the colours are pulled in so they stay on screen. The wash fades out before the hero ends, and the page never scrolls sideways.
- **Shared code:** the posters, their colours, the grain and the fade move to `lib/posterBlobs.ts`, used by both backdrops.

## Capabilities

### Modified Capabilities
- `website`: the homepage hero's background.

## Impact

- `apps/site`: `components/HeroMedia.astro` (new), `lib/posterBlobs.ts` (new), `components/SideMedia.astro`, `pages/index.astro`.
