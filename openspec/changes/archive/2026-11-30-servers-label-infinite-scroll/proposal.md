## Why
- **"Server" label:** the sidebar entry lists every server the person manages, so "Servers" says what it holds.
- **"Show more" button:** in a big library, scrolling or moving down with a remote means stopping to press it every 120 titles.

## What Changes
- **Sidebar:** the "Server" entry becomes "Servers".
- **Library pages** load the next titles on their own when the end of the grid comes near (infinite scroll), with the same sort, filters and search. A short loading row shows while they arrive, and the end of the list says how many titles there are. With a D-pad, moving focus to the last row brings in the next page the same way.

## Capabilities
### New Capabilities
None.

### Modified Capabilities
- `web-ui`: Navigation shell and setup checklist, Server administration, Library view controls.

## Impact
- **Web:** `components/AppNav.tsx`, `pages/libraries/[server]/[id].tsx`.
- **E2E:** `multiserver.mjs`, `smoke.mjs` (link name) and `library.mjs` (scrolling).
- **No server change.**
