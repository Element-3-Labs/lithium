## Why
A library can only be read A–Z. People want to see the best-rated or newest titles first, pick up what they watched lately, and narrow a big library to one genre or to what they haven't watched.

## What Changes
- **`GET /libraries/{id}/items`** takes:
  - `sort` = `title` | `added` | `year` | `rating` | `played`, with `order` = `asc` | `desc`;
  - `unwatched=true`;
  - `genre=<name>`.

  Missing values (no year, no rating, never played) always come last.
- **New `GET /libraries/{id}/genres`:** the genres in a library, with counts.
- **The library page** gets a Sort select, an order button, an "Unwatched" toggle and a Genre select. The view is kept in the URL and remembered per library on the device.

## Capabilities
### New Capabilities
None.

### Modified Capabilities
- `library-browsing`: Library contents (sorting, filters, genres).

## Impact
- **Server:** `src/api/items.rs`, `src/api/mod.rs`; tests in `tests/library_sort.rs`.
- **Web:** `pages/libraries/[server]/[id].tsx` and new `lib/librarySort.ts`.
