## Why
> Its "Back goes to the page above" requirements are superseded by `back-follows-history`: Back retraces the pages visited.

Back went to whatever page came before, so its target depended on how the person got there, and on desktop and iPad the page it returned to was built again (layout shifts, lost place). People expect Back to climb the app: an album to its artist, its library, then Home. On the Apple TV, pressing Back a few times too many left the app.

## What Changes
- Back (the Back button, Escape, Backspace, ⌘[ / Alt+←, the mouse's back button, a TV remote's Back) goes to the page above, wherever the person came from:
  - album → artist → its library → Home; track → album;
  - episode → season → show → its library → Home;
  - movie, show, artist, video → its library → Home;
  - a Discover row → Discover, a playlist → Playlists, a settings page → Settings, server pages up their own tree, everything else → Home.
  Back on Home does nothing. A page above that is kept (below) shows again as it was; otherwise it replaces the page in history.
- Pages are kept alive under the next one on phones; wider and in TV mode one page is rendered at a time (kept pages at every width were tried, and tripled the page and slowed Back on a desktop); beside the phone's slides, pages change at once (no cross-fade, no poster morph: both slowed every page change).
- The media menu gains "Go to artist" (track), "Go to show" (episode) and "Go to <library>" (every title, not on that library's page).
- Apple TV: only holding Back leaves the app; Back with nothing to go back to goes to Home, and on Home brings the focus back to its top. The Apple TV follows the same parents.

## Impact
- `packages/core/src/parents.ts` (`pageParent`, `titleParent`), shared by the web and the Apple TV.
- Web: `lib/parentPage.ts`, `BackButton`, `lib/tv.ts`, `main.tsx`, `lib/nav.tsx` (no view transition), `layouts/Default.tsx`, `PageStack`, `lib/pageStack.ts`, the title page, `ItemMenu`.
- Apple TV: `_layout.tsx` (Menu key), `ItemMenu.tsx`, Back.
- Risk: App Review may reject an Apple TV app whose Back doesn't leave from Home; the fallback is "press Back twice to leave".
