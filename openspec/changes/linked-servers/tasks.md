# Tasks

## 1. Linking two servers
- [x] 1.1 Migration 0090: `server_links`, `link_plays`, `links`, `link_libraries`, `linked_sources`, `libraries.link_id`, and invites of kind `link` with limits. Verify: `cargo nextest run` passes with the migration applied.
- [x] 1.2 Sharing side:
  - `POST/GET /api/v1/server-links/codes` (admins; revoked with `DELETE /invites/{id}`);
  - `POST /api/v1/federation/link` over iroh only: claim the code, make or renew the link account, grant its libraries, return a token. A different `link_version` gives 426, naming the server to update.

  Verify: `tests/it/linked.rs` covers plain HTTP (403), reuse (409), a non-admin (403), and a version mismatch (426).
- [x] 1.3 Linking side: `POST/GET/DELETE /api/v1/linked-servers` redeems the code over iroh, stores the link with its token sealed, and its libraries as not shown. Removing tells the other server. Verify: `linked.rs` covers the sealed token being unusable, and removal from Home deleting Den's account.
- [x] 1.4 Docs: a "Linked servers" section in `docs/architecture/federation.md`, and the PRD's sharing row. Verify: read through.

## 2. The catalog copy
- [x] 2.1 Sharing side: `GET /api/v1/federation/shared` (libraries, address, stamp) and `GET /api/v1/federation/catalog?library=&after=`, for link accounts only. Verify: `linked.rs` covers a regular account getting 403.
- [x] 2.2 Linking side: `PUT /api/v1/linked-servers/{id}/libraries/{library}` (own library, new, or not shown; linked-only titles move, keeping their ids), and `linked::sync`:
  - match by tmdb, then imdb, then thetvdb, and episodes by numbers;
  - make missing titles with a scan's key, metadata pending;
  - keep sources in step;
  - the scan's orphan removal keeps titles with linked sources.

  Verify: `linked.rs` covers Heat merged with two sources, Ronin made, the new library, the move back with the same id, and "not shown".
- [x] 2.3 A minute's check of each link's stamp (full copy every 6 hours), `POST /linked-servers/{id}/sync`, and unreachable or removed links. Verify: `linked.rs` covers a file deleted on Den leaving, and Den removing the link (status removed, own files only).
- [x] 2.4 Access is the linking server's own: library access and age limits. Verify: `linked.rs` covers a child's age limit refusing a linked film.

## 3. Playing linked sources
- [x] 3.1 `ItemDetail.files` gets linked sources (negative ids, `server`, `reachable`, quality), best first. Regenerate `openapi.json` and `packages/api-client`. Verify: `linked.rs` covers the source order and labels.
- [x] 3.2 `POST /files/{-id}/playback` opens the session on the linked server:
  - URLs on its address, else relayed by `/api/v1/linked-servers/{id}/relay/…`;
  - a device's previous linked session is stopped;
  - stops are forwarded.

  Verify: `linked.rs` covers relayed bytes, progress kept at home only, and the address variant.
- [x] 3.3 Sharing side: `max_streams` (429 "Den is busy: …"), `max_bitrate`, and the activity (`GET /server-links`: streams, recent titles). Verify: `linked.rs` covers a second stream refused until the first stops.
- [x] 3.4 Unreachable links: their sources sort last with `reachable: false`, and a play says "On Den, not reachable now". Verify: covered by `linked::start`'s error path; the web shows it (4.2).

## 4. Web
- [x] 4.1 Settings → Linked servers:
  - **Share with a server:** make a code (libraries, streams, quality), pending codes, linked servers with their libraries, limits, activity and removal, and the direct address.
  - **Show a server:** link with a code; each link's libraries and where they show; status; remove.
  - D-pad usable, with `data-arrival`.

  Verify: e2e `apps/web/tests/e2e/linked-servers.mjs` (two servers from the runner) links them and places Films in Movies.
- [x] 4.2 Title page: "Play from…" lists a title's files with their server, and Media info names a linked source's server. Verify: `linked-servers.mjs` covers Sam playing Den's film through the relay, the "Play from Den" entry, Den's activity, and his progress kept at home (merging into one title is covered by `linked.rs`: the e2e servers have no TMDB key to match by); `node tests/e2e/run.mjs linked-servers title-actions multiserver` passes.
- [x] 4.3 Site docs: the sharing page explains linked servers. Verify: `pnpm --filter site build`.

## 5. Apple TV
- [x] 5.1 Media info names a linked source's server. Linked titles already play through `files[0]`. Media info is core's `mediaInfoSections`, shared with the web. Verify: `packages/core/tests/mediaInfo.test.ts` covers the Server and Quality rows; `npx tsc --noEmit` in `apps/appletv`.
