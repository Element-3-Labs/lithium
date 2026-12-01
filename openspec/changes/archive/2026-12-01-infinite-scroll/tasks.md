## 1. Server
- [x] 1.1 `GET /search` takes `offset`
- [x] 1.2 `GET /home` takes `offset` (0–900, `400` beyond) for every section
- [x] 1.3 Integration tests: pages continue each other; bad offsets refused
- [x] 1.4 Regenerate the api-client

## 2. Web
- [x] 2.1 `LoadMore`: loads near the end, a button for keyboards and remotes, loading and "Try again" states, one page at a time
- [x] 2.2 Search pages each server as you scroll
- [x] 2.3 Home sections expanded with "Show all" load 40 per server and page
- [x] 2.4 Discover row pages and Discover search load as you scroll (TMDB pages, MusicBrainz offsets)
- [x] 2.5 The Matches page loads as you scroll
- [x] 2.6 Unit tests for Discover search pages; e2e scrolls a list and sees more load
