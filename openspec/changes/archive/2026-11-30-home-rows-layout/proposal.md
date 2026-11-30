## Why
Home sections wrap into tall grids, so the page gets long and the rows below are hard to reach. Top watched shows the viewer's own progress bar, which isn't what that row is about. The section switches sit at the bottom of the page, where few people find them.

## What Changes
- **Rows:** every Home section is one horizontal row of titles (20 by default) with "Show all". On a Home section, "Show all" expands the row into a full grid in place, loading up to 100 titles. On a library shelf, it opens the library page.
- **Top watched:** posters there have no progress bar.
- **Home settings:** a button at the top right of Home opens a modal with the section and shelf switches (moved from "Customize home") and "Titles per row" (10, 20, 30, 50), remembered on the device.
- **API:** `GET /api/v1/home` takes `limit` (1–100, default 20).

## Capabilities
### New Capabilities
None.

### Modified Capabilities
- `home-sections`: Home rows from every server (`limit`), Home layout.

## Impact
- **Server:** `src/api/home.rs`.
- **Web:** `pages/index.tsx`, `components/CustomizeHome.tsx` (renamed to the Home settings modal), `lib/homeSections.ts`, `PosterTile` (no-progress option).
