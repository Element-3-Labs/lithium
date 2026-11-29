# Proposal: add-indexers

## Why

M3 (acquisition) starts with finding releases. Lithium must talk to the indexers the owner already uses (through Prowlarr or Jackett, or an indexer's own Torznab/Newznab API) without shipping any indexer definitions itself (PRD §6: content-neutral core).

## What Changes

- **Indexers:** the owner adds Torznab (torrent) or Newznab (Usenet) endpoints with a URL and API key. The key is write-only.
  - A test checks the endpoint's capabilities.
  - Indexers can be disabled and given a priority.
  - Each records its last error.
- **Search:** one query fans out to every enabled indexer in parallel, with a per-indexer timeout. It can be by text or, when supported, by IMDb, TMDB or TVDB id, season and episode. Results are merged and de-duplicated.
- **Release names are parsed:**
  - title, year, season and episode(s);
  - resolution, source (Remux, BluRay, WEB-DL, WEBRip, HDTV, DVD), codec, HDR format, audio;
  - languages, release group, proper or repack.
- **Web UI:** Settings → Indexers to add, test, enable and remove indexers.

## Non-goals

Bundled indexer definitions or scrapers (never in core), quality decisions (`add-quality-profiles`), grabbing (`add-torrent-engine`, `add-monitoring`).

## Capabilities

### New Capabilities
- `indexers`: indexer configuration, search, release parsing.
