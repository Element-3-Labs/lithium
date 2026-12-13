## Why
What a file holds (resolution, codecs, bitrate, audio and subtitle tracks) only shows while it plays (Stream info) or, for admins, as a file name in a title page's Details. People want to check it straight from a title's menu, in every app.

## What Changes
- Every media menu (a tile's context menu, a title page's "⋯", a track row, a playlist row, a queue row, the command palette's actions on a result) gains **Media info**.
- It opens a dialog: what the item is (kind, year, length, genres, studio, country, rating, music's audio format, when added, metadata state, external ids), then each file: name, size, container, length, overall bitrate, and every video, audio and subtitle stream (codec, resolution, profile, bit depth, frame rate, HDR; language, channels, sample rate; forced, default).
- The rows come from one shared function in `@lithium/core` (`mediaInfoSections`), so the Apple TV shows the same.
- No server change: `GET /api/v1/items/{id}` (its files) and `GET /api/v1/files/{id}/info` (each file's streams) already give it all.

## Impact
- Core: `packages/core/src/mediaInfo.ts` (+ tests).
- Web: `components/MediaInfoDialog.tsx` (mounted once in the layout), `ItemMenu`, the title page, `QueuePanel`, the playlist page.
- Apple TV: the same entry and dialog in its `ItemMenu` (owned by the Apple TV session).
