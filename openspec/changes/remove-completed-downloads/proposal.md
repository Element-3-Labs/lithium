## Why
Clearing finished downloads was hidden in the "All downloads" menu, ran without asking, and didn't say that seeding ones stop before their seed goal. Toasts at the bottom right were easy to miss.

## What Changes
- A "Remove completed" button on the Downloads page, shown when something has completed. It asks first and warns that the ones still seeding stop now, even if their seed goal (ratio or time) isn't reached. Files and library copies stay. The old menu item goes.
- Toasts show at the top right.

## Impact
- Web: the Downloads page, the layouts' Toaster. Server unchanged (`POST /downloads/remove-finished`).
