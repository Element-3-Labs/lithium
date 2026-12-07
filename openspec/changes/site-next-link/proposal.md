## Why
The "Next" link at the end of topic and feature pages was a grey card with a small "Continue" button: heavy, and out of step with the site's card-free footer and donation call.

## What Changes
- One shared `NextLink` component for topic pages (media, devices) and feature pages.
- No card: a hairline above, a small "Next" label, the next page's title large, its description, and a round arrow that fills amber and slides forward on hover.
- An `arrow` icon in the site's icon set.

## Impact
- `apps/site/src/components/NextLink.astro` (new), `TopicPage.astro`, `pages/features/[slug].astro`, `icons.ts`.
