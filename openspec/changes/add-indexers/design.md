# Design: add-indexers

- **Module:** `acquire::{indexer, release}`.
- **Table:** `indexers(id, name, kind, url, api_key, categories, enabled, priority, last_error, last_checked_at, created_at)`. The API key never leaves the server.
- **Protocol:** Torznab and Newznab share Newznab's API: `?t=caps`, `?t=search|movie|tvsearch&q=&imdbid=&tmdbid=&tvdbid=&season=&ep=&cat=&apikey=`. Responses are RSS with `torznab:attr` / `newznab:attr` elements, parsed with `quick-xml` into `Release`:
  - title, guid, download link (magnet or `.torrent` or `.nzb` URL), size, publish date;
  - seeders, peers, info hash;
  - categories, indexer id.
- **Search behaviour:**
  - Indexers are queried in parallel, 20 s timeout each.
  - Failures are recorded on the indexer and don't fail the search.
  - Results are de-duplicated by info hash, else by guid.
  - Each result carries `ReleaseInfo` from `release::parse(title)`.
- **Ids:** a capability check (`caps`) remembers which id searches an indexer supports (`movie-search` with `imdbid`/`tmdbid`, `tv-search` with `tvdbid`). Unsupported ids fall back to a text query built from title and year, or title SxxEyy.
