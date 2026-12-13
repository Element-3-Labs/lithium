## 1. Core
- [x] 1.1 `mediaInfoSections`, `videoLine`, `audioLine`, `subtitleLine` in `packages/core/src/mediaInfo.ts`, with `tests/mediaInfo.test.ts`

## 2. Web
- [x] 2.1 `components/MediaInfoDialog.tsx` (`showMediaInfo(server, id)`), mounted in `layouts/Default.tsx`
- [x] 2.2 Media info in `ItemMenu` (tiles, command palette), the title page's header and track rows, `QueuePanel` rows (not catalog previews), playlist rows
- [x] 2.3 e2e `apps/web/tests/e2e/media-info.mjs`: a movie tile's menu → Media info shows its file's streams; a track row's menu too; Escape closes it

## 3. Apple TV
- [x] 3.1 Media info in the Apple TV's `ItemMenu`, a dialog listing `mediaInfoSections` (handed to the Apple TV session)
