# Proposal

## Why

The homepage's top looked like a different site from every other page: its own blurred-poster colour wash instead of the shared top-right backdrop, and a bigger headline set lower.

## What Changes

- **No backdrop anywhere:** the hero's blurred-poster wash (`HeroMedia`) goes, and so does the top-right backdrop every other page showed (the default image, or the page's first screenshot blurred on feature, media and device pages). Every page now starts on the plain ground; the homepage's warmth comes from the glow around its screenshot. This replaces the unarchived `site-hero-media` change, which is withdrawn.
- **The same header scale:** the homepage headline uses the other pages' title size (4xl, 6xl from small screens) and top spacing.
- The hero keeps the network drawing, the screenshot and its guide lines.

## Capabilities

### Modified Capabilities
- `website`: the homepage hero's backdrop and title.

## Impact

- `apps/site`: `pages/index.astro`, `layouts/Base.astro` (the backdrop and its `plain` and `backdrop` options), `styles/site.css`, `pages/features/[slug].astro`, `components/TopicPage.astro`, `lib/posterBlobs.ts` (comment); `components/HeroMedia.astro` and `assets/background.jpg` removed.
