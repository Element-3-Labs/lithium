## Why

The whole page cross-fades on every link, which feels slow. On a phone, going from a music library to an artist to an album rebuilds each page on Back: its lists load again and its scroll comes back late. The iPhone home-screen app also has no Back gesture of its own.

## What Changes

- Pages no longer cross-fade. The poster still moves from its tile into the title page (desktop and TV).
- In the phone layout (below 768 px), a page opened from another slides in from the right, on top of it. The page underneath stays alive, hidden: Back slides the top page away and shows it at once, with its scroll and state. Up to 4 pages are kept; opening a tab starts again from that tab's page.
- In the installed home-screen app, a swipe from the left edge goes back, following the finger.
- With reduced motion, pages change at once; the stack still keeps pages alive.

## Impact

- `apps/web`: `styles.css`, `lib/nav.tsx`, `router.tsx`, new `components/PageStack.tsx` and `lib/pageStack.ts`.
- e2e: new `apps/web/tests/e2e/phone-page-stack.mjs`.
