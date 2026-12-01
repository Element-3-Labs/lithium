## Why
Several lists of titles stop after their first page or ask for a click to show more: Search shows the first 40 matches only, Home's "Show all" stops at 100, and Discover's row pages, Discover search and the Matches page need a button for each page.

## What Changes
- A shared end-of-list piece loads the next page as the person nears it, keeps a "Load more" button for keyboards and remotes, says when it's loading, and offers "Try again" when a page fails.
- Search (`GET /search` gains `offset`), Home sections expanded with "Show all" (`GET /home` gains `offset`, 0–900), Discover row pages and Discover search (TMDB pages, MusicBrainz offsets), and the Matches page load endlessly. The library grid already did.
- Lists that come whole (a person's credits, the wanted list, requests, seasons and episodes, the calendar) are unchanged.

## Capabilities
### New Capabilities
### Modified Capabilities
- `home-sections`: Home rows page with `offset`; expanded sections load as you scroll.
- `library-browsing`: search pages with `offset`.
- `discover`: search results and row pages load as you scroll.
- `web-ui`: endless lists.

## Impact
Server `api/search.rs`, `api/home.rs` and their tests; the api-client schema; web `LoadMore`, `Row`, and the Home, Search, Discover, Discover row and Matches pages.
