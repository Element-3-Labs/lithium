## 1. Server

- [x] 1.1 `unavailable_message` setting in `api/server_settings.rs` (read and update, 280 characters), the `server.changed` event, and the field on `GET /api/v1/me`.
- [x] 1.2 Test in `tests/it/server_settings.rs`; regenerate the API client.

## 2. Client

- [x] 2.1 Live reachability: `lib/session.ts` store and hooks, fed by `lib/events.ts` (closed for 4 s, then a health check) and `pageFetch` (status 0 down, any answer up), and `navigator.onLine`. The message is cached per server. Unit tests.
- [x] 2.2 Libraries cached per server (`lib/libraries.ts`), so a down server's libraries stay listed. Test.
- [x] 2.3 `ServerDown` (the Home line and the empty state), the tile mark (`TileBadge`, `PosterTile`, the playlist tile), the sidebar icon (`AppNav`, `HubLibraries`), the library and title pages, Settings → Servers.
- [x] 2.4 The message field in the server settings page.

## 3. Checks

- [ ] 3.1 Pre-commit checks, an e2e script (one server failing), and a hand test with two servers.
