## Why
Pages without artwork of their own showed a grey photo in the top-right corner. The website has moved to a soft amber glow; the app should share that light.

## What Changes
- The default backdrop is the website's amber glow (a blurred, slowly turning conic gradient) with its film grain, in the top-right corner, instead of `background.jpg`.
- The glow holds still under reduced motion and in TV mode.
- `apps/web/src/assets/background.jpg` is deleted.

## Impact
- `apps/web/src/components/FocusBackdrop.tsx`, `apps/web/src/styles.css`.
