## Why

Problems that need the owner's hand (the public name not verified in DNS, a failing backup, an indexer or connection in error) only show on their settings page, so they go unnoticed until something breaks. Owners and admins should see them on Home.

## What Changes

- `GET /api/v1/server/warnings` (owners and admins): what needs fixing now, each with a stable `kind`, a sentence, and the settings page that fixes it:
  - the public name not verified (record missing, pointing to another server, or DNS unreachable);
  - the last backup failed, or backups kept on the server's own disk (only while backups are scheduled);
  - an enabled indexer, an app connection or an enabled server notification channel whose last attempt failed;
  - subtitle languages wanted without an OpenSubtitles key;
  - a network share offline.
- Home shows a warnings banner above the rows, for owners and admins only: one line per warning, each linking to its settings page, the server's name in front when several servers are in use. It goes away once nothing needs fixing; there is no dismiss (fixing it is the way).
- Not included: storage almost full (measuring free space on every library folder at each Home load is slow on network shares; it stays a notification).

## Capabilities

### Modified Capabilities
- `server-overview`: the server lists its warnings.
- `web-ui`: the warnings banner on Home.

## Impact

`crates/lithium-server`: `api/warnings.rs` (new), `api/mod.rs`, `tests/it/warnings.rs` (new). `packages/api-client` (generated). `apps/web`: `components/ServerWarnings.tsx` (new), `pages/index.tsx`, `tests/e2e/server-warnings.mjs` (new).
