## 1. Web
- [x] 1.1 `QueuePanel.tsx`: on wider screens, a full-height panel along the right edge (36rem), sliding in from the right
- [x] 1.2 `spatialNav.ts`: held Right opens the queue (the bar's Queue button), held Left focuses the sidebar's first item (Home); tests in `tests/spatialNav.test.ts`
- [x] 1.3 e2e: `apps/web/tests/e2e/queue.mjs` checks the panel's place, held Left and held Right

## 2. Apple TV
- [x] 2.1 `QueueSheet.tsx`: a full-height panel along the right edge (560 pt), as the video Settings panel
- [x] 2.2 `HeldArrows.swift` (replaces `HoldDown.swift`): press-only recognizers for Down, Left and Right
- [x] 2.3 `holdArrow` in `lib/control.ts` (unit tested); `MusicPlayer.tsx` handles held Right, `Sidebar.tsx` handles held Left
- [x] 2.4 e2e: `apps/web/tests/e2e/appletv.mjs` holds Right (the queue on the right) and Left (Home)

## 3. Website
- [x] 3.1 The remote and keyboard shortcuts on the site name held Right and held Left
