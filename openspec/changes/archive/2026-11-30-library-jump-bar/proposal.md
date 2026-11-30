## Why
In a big library, reaching "W" or the 1980s means a long scroll, because pages load 120 titles at a time. Plex has a column of markers beside the grid that jumps straight there.

## What Changes
- **New `GET /libraries/{id}/items/index`:** with the listing's sort, order, filters and search, it lists the groups in display order and where each one starts:
  - title → `#`, `A`–`Z`;
  - year → decades;
  - rating → whole score out of 10;
  - added → year added;
  - played → year last played (or "Never").
- **The library grid** keeps one cell per title, a placeholder until its page loads. Pages load as their cells come into view, so a jump can land anywhere.
- **A jump bar on the right** lists the groups (for titles, always `#` A–Z with empty letters dimmed), highlights the current one and jumps on click or Enter.

## Capabilities
### New Capabilities
None.

### Modified Capabilities
- `library-browsing`: Library contents (index).
- `web-ui`: Library view controls (jump bar, placeholder grid).

## Impact
- **Server:** `src/api/items.rs`, `src/api/mod.rs`; tests in `tests/library_sort.rs`.
- **Web:** `pages/libraries/[server]/[id].tsx`, new `components/JumpBar.tsx` and `lib/jumpBar.ts`.
