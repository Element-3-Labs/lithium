## Why
Discover lists titles, but a person can't watch a trailer, hear an album, see a show's seasons and next air dates, search, or open a whole row. "Add" hides that a request is sent, and with several servers the person can't choose where it goes. Pages have no Back control, and the desktop app ignores the mouse's back and forward buttons.

## What Changes
- Not-here view: a trailer for movies and shows (TMDB videos, YouTube embed); an album's tracks with 30-second previews (MusicBrainz tracks, iTunes previews); a show's seasons and episodes, next episode and next season (TVmaze).
- Library show pages: the next episode and next season dates (TVmaze).
- "Add"/"Request" buttons read "Request to add"; the request dialog lets the person choose the server when several let them ask.
- Discover gets a search field (TMDB, TVmaze without a key, MusicBrainz).
- "Show all" opens a page per row, with more pages from TMDB.
- A Back button on every page but Home; mouse back/forward buttons on the desktop app.

## Capabilities
### New Capabilities
- None

### Modified Capabilities
- `discover`: trailers, previews, seasons, search, row pages, server choice for requests.

## Impact
`apps/web` only: `lib/discover/*`, `components/{NotHere,RequestDialog,BackButton,NextAiring}.tsx`, `pages/discover.tsx`, `pages/discover/[row].tsx`, `pages/title/[ref].tsx`, `pages/requests.tsx`, `layouts/Default.tsx`, `main.tsx`. New public source: the iTunes Search API (no key, CORS open).
