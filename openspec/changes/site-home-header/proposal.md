# Proposal

## Why

The homepage's top looked like a different site from every other page: its own blurred-poster colour wash instead of the shared top-right backdrop, and a bigger headline set lower.

## What Changes

- **The shared backdrop:** the homepage shows the same top-right backdrop as the other pages. The hero's blurred-poster wash (`HeroMedia`) goes, and so does the `plain` option of the page layout, which only the homepage used. This replaces the unarchived `site-hero-media` change, which is withdrawn.
- **The same header scale:** the homepage headline uses the other pages' title size (4xl, 6xl from small screens) and top spacing.
- The hero keeps the network drawing, the screenshot and its guide lines.

## Capabilities

### Modified Capabilities
- `website`: the homepage hero's backdrop and title.

## Impact

- `apps/site`: `pages/index.astro`, `layouts/Base.astro`, `lib/posterBlobs.ts` (comment), `components/HeroMedia.astro` (removed).
