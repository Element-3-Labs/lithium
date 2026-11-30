## Context

- `indexer::fetch(client, url, api_key, params)` serves both searches (`api/indexers.rs search_all`) and capability checks.
- `torrents::resolve_link(link)` fetches `.torrent` URLs, for manual adds and grabs. It doesn't know which indexer a link came from, but both callers do (`indexer_id`).
- Seeding stops in the engine's tick, using the global settings.

## Decisions

### Auth is an `IndexerAuth` value built from the row
- `IndexerAuth {api_key, basic: Option<(user, pass)>, cookie, host}` is loaded once per indexer.
- `fetch` adds the API key query parameter, Basic auth and `Cookie` as today's key is added.
- `resolve_link(link, auth: Option<&IndexerAuth>)` adds Basic auth and the cookie only when the link's host equals the indexer URL's host. This keeps a private cookie from reaching a third-party host the feed links to.
- Redirects are followed by hand. The same-host rule is checked again on the redirect target.

### Challenge detection and solving
- **Detected challenge:** a `403`/`503` response that has `cf-mitigated: challenge`, a `server: cloudflare` header with "Just a moment" in the body, or a body with `challenge-platform`.
- **The solver protocol** is FlareSolverr's v1 API, which other solvers implement too:
  - Lithium sends `POST {solver}/v1 {"cmd":"request.get","url":<url>,"maxTimeout":60000}`;
  - it reads `solution.cookies[] {name,value}` and `solution.userAgent`.
- **Reuse.** The cookies and user agent are cached in memory per host for 30 minutes. Requests to that host then send them (merged with the indexer's own cookie) and that user agent, because clearance cookies are tied to the user agent.
- **Retry once.** After solving, the request is retried once. A second challenge is an error: "the site's anti-bot check couldn't be passed".
- **Alternative considered:** use the solver's response body directly. Rejected: browsers wrap XML feeds in a viewer page, so the Torznab XML would be lost.
- **Setting:** `indexer_solver_url`, validated as an http(s) URL. Empty disables solving.
- **Trust.** The solver sees the URLs, which can hold the API key. It is the owner's own service, and the UI says so.

### Seeding rules per indexer
- Downloads already store `indexer_id`. In each tick, the engine loads the indexer's `seed_ratio`/`seed_minutes`; a NULL value falls back to the global one.
- **Rule:**
  - When the indexer sets either value, both effective limits must be met: AND, with 0 meaning "no requirement".
  - Otherwise, the global OR rule stays, so today's behaviour doesn't change.
- **Shortcut:** the limits are read when the engine checks each download, not cached.

### Write-only fields
- The API returns `username` but never the password or cookie: it returns `password_set` and `cookie_set`.
- An empty string clears a field, as `api_key` does.

## Risks / Trade-offs

- **Fragile detection.** Challenge detection is heuristic. If it misses, the error is the site's status, the same as today.
- **Lost on restart.** Clearance cookies live in memory only, so a restart costs one solver call per host.
