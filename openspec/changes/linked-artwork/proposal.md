## Why
Titles from a linked server waited for this server's own match to get a poster. A server without a
TMDB key never matched them, so they showed no artwork, even though the linked server had it.

## What Changes
- The linked server's catalog sends each title's poster and backdrop at their provider (absent from older
  servers, so links keep working both ways).
- This server keeps them for its title where it has none of its own, and shows them before (or without) a match.
- Only https images of the providers' hosts (TMDB, TheTVDB, TVmaze) are taken: this server fetches them,
  and anything else could point it at its own network.

## Impact
- Server: `linked.rs` (`CatalogTitle`, `place`, `provider_image`), `api/linked.rs` (catalog).
- API client regenerated.
- Tests: `tests/it/linked.rs` (a linked title's poster; a backdrop elsewhere refused), a unit test of the hosts.
