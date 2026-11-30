# Design

## Context
See proposal. Today `apps/web/src/lib/connection.ts` holds one server (served: same origin with cookie; app: stored address and token). `events.ts`, `image.tsx`, `session.ts`, `libraries.ts` and every page assume it. Ids in routes are bare numbers.

## Decisions

### 1. Server registry (`lib/servers.ts`)
- **Entries:** `{ key, url, name, token, user }`, stored in `localStorage` (`lithium-servers`).
  - `key` is the server's public key (`/health.public_key`), stable across address changes.
  - `url` is `''` for the origin server in served mode (cookie authentication, `token: null`).
- **API:** `api(key)` returns that server's client; `absolute(key, path)` makes absolute URLs; `useServers()` returns the signed-in entries.
- **Unauthorized:** the handler takes the server key and marks only that entry signed out.
- **Migration:** the old single-server keys (`lithium-server`, `lithium-token`) become the first entry.

### 2. References
- **Library:** `<serverKey>:<id>`.
- **Title:** `tmdb-603`, `imdb-tt…`, `thetvdb-…`, `tvmaze-…`, `mb-…` (best id per kind: movies use tmdb, then imdb; shows use tvdb, then tvmaze, then tmdb, then imdb; music uses musicbrainz). Without any id: `s-<serverKey>-<itemId>`.
- **Pure helpers** in `lib/titles.ts` (unit-tested): `titleRef(item)`, `parseRef`, `mergeTitles` (dedupe search and continue-watching results by any shared provider id), `mergeChildren` (seasons and episodes by `index_number`), `latest` (the most recent position).

### 3. The title page
1. **Resolve sources:**
   - from a provider ref: `items/lookup` on every server (`kind` given), in parallel;
   - from an `s-` ref: that one item.
2. **Show:** details from the first source (servers in list order).
3. **Children:** each source's `/items/{id}/children` merged, each merged child keeping its sources.
4. **Play:** `SourcePicker` when there are several sources. It reads `files` from `GET /items/{id}` for each source on demand (resolution, HDR, size).

### 4. Administration
- **Routes:** admin pages move to `pages/server/[key]/…`, reusing the page components. They read the key from the route through `useServerKey()`, which `api()` calls use.
- **Guard:** for `/server/:key/*`, the person must be owner or admin on that server.
- **Navigation:** the "Server" entry lists the administered servers.

### 5. Events and images
- **Events:** one socket per server; `ServerEvent` gains `server`. The library store patches entries by `server:id`.
- **Images:** the blob cache key and token selection depend on the server.

## Risks / Trade-offs
- **Many requests:** N servers × requests on Home and Search. Requests run in parallel, and failures per server are tolerated (that server's content is skipped, with a note).
- **Wrong matches:** a title with wrong provider ids on one server merges wrongly. The source picker shows the server and library, so the person can tell.
- **Browser limits:** reaching a server on another origin needs HTTP(S) reachability and CORS (already open to any origin), and an HTTPS page can't call an HTTP server (mixed content). The add-server dialog says so.
