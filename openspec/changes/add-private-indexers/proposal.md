## Why

Private trackers are reached today through a Torznab/Newznab endpoint with an API key, usually through Prowlarr or Jackett. Three things are missing:

- **Credentials beyond the API key.** Some endpoints sit behind HTTP Basic auth (a reverse-proxied Jackett), or need a session cookie for their `.torrent` links. Lithium can send neither.
- **Anti-bot challenges.** Sites behind Cloudflare answer with a "checking your browser" challenge. The usual answer is a FlareSolverr-compatible solver, which Lithium doesn't support.
- **Seeding rules.** Private trackers expect a minimum share ratio and seeding time. Today's global "stop at ratio OR time" makes it easy to stop too early.

## What Changes

- **Per-indexer credentials, all write-only:**
  - a username and password for HTTP Basic auth;
  - a cookie header.

  They are sent with searches. They are also sent when fetching a `.torrent` link, but only when the link is on the same host as the indexer, never to another site.
- **Challenge solver:**
  - The admin enters a solver URL in Settings → Indexers (none by default).
  - When an indexer answers with an anti-bot challenge, Lithium asks the solver to pass it, keeps the clearance cookies and browser identity for that host for 30 minutes, and retries the request.
  - With no solver configured, the error says the site needs one.
- **Seeding rules for private trackers:**
  - Each indexer can set its own minimum share ratio and seeding time; an empty value uses the global setting.
  - When an indexer sets both, a download from it stops seeding only once both are met.
  - The torrent's own "private" flag is respected by the engine: no DHT or peer exchange.
- **"Private tracker" in the UI.** The indexer dialog's Advanced section groups the credentials and seeding rules. It explains that site logins and image captchas are handled by Prowlarr or Jackett.

Non-goals:
- tracker or site definitions, and logins with forms or image captchas. These need per-site definitions, which are addon territory (PRD §6, content-neutral core). Prowlarr and Jackett already do this and expose Torznab.
- captcha-solving services that use human workers.

## Capabilities

### New Capabilities

### Modified Capabilities
- `indexers`: credentials, the challenge solver, and per-indexer seeding rules.
- `downloads`: per-indexer seeding rules, and credentials when fetching `.torrent` files.

## Impact

- **Migration** `0025_private_indexers.sql`: new `indexers` columns `username`, `password`, `cookie`, `seed_ratio`, `seed_minutes`.
- **Server:**
  - `acquire/indexer.rs`: an authenticated fetch, challenge detection, and the solver client with its cookie cache;
  - `acquire/torrents.rs`: `resolve_link` with credentials, and seeding rules per download;
  - `api/indexers.rs`: the new fields and the solver setting;
  - `monitor.rs` and `api/downloads.rs`: pass the indexer to `resolve_link`.
- **UI:** `pages/settings/indexers.vue`.
