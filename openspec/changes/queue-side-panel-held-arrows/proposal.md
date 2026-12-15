## Why
The queue opened as a dialog in the middle of the screen, covering the page, and on a TV it took several presses to reach. Two held arrows were still unused: Right and Left.

## What Changes
- On wider screens, and on the Apple TV, the queue is a panel along the right edge, full height, like the video player's Settings panel but wider (36rem on the web, 560 pt on the Apple TV). It slides in from the right. Phones keep the sheet that rises from the bottom.
- Holding Right for half a second, while a song plays in the bar, opens the queue. This works from anywhere outside a dialog or the full-screen player.
- Holding Left for half a second focuses the sidebar's first item: Home, or the item the person put first.
- A short Right or Left still moves focus. While a held arrow waits, its key repeats don't move focus; when no song plays, held Right keeps moving right.
- On the Apple TV, the native press-only recognizer covers Left and Right as well as Down (`HeldArrows.swift`). Each hold acts once.

## Impact
- Web: `apps/web/src/components/QueuePanel.tsx` and `apps/web/src/lib/spatialNav.ts`, with tests in `apps/web/tests/spatialNav.test.ts`. Every app built on the web UI follows: desktop, Android TV, Fire TV, Tizen, webOS, Xbox and the browser.
- Apple TV: `src/components/music/QueueSheet.tsx`, `MusicPlayer.tsx`, `Sidebar.tsx`, `src/lib/control.ts` (`holdArrow`), and `modules/focus-sound/ios/HeldArrows.swift`, which replaces `HoldDown.swift`.
- e2e: `apps/web/tests/e2e/queue.mjs` and `apps/web/tests/e2e/appletv.mjs`.
