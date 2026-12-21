## Why
People can ask for a movie, a show or an album, but not for an artist: to get a band's music they ask album by album, and new albums need a new request each time. Admins can already follow an artist (monitored artists), so a request for an artist can become that.

## What Changes
- Requests take a fourth kind, `artist` (a MusicBrainz artist id): search, ask, accept and refuse work as for albums.
- Accepted, the artist is followed in a Music library: all their albums or only new ones, as the admin chooses (all by default). People allowed to add directly, and admins, follow them at once; an artist already followed accepts the request at once.
- Requests and the artist's page, in every app (web, desktop, phones, TVs, Apple TV): an **Artists** choice beside Movies, Shows and Albums (was "Music"); **Request to add** on an artist no server has; the admin's accept dialog asks which albums to get.
- The agents' tools (`find_to_request`, `request_title`) and the command palette take artists.

## Capabilities

### Modified Capabilities
- `requests`: an artist can be asked for, and accepting follows them.

## Impact
- Server: migration `0121_artist_requests.sql` (the requests kind check), `api/requests.rs`, `api/wanted.rs` (provider of artists), `mcp.rs`.
- Shared: `packages/core` (discover artist detail and request keys, palette), generated API client.
- Web and Apple TV: requests page, request dialog, artist page (NotHere), discover tiles, admin requests page (web).
- Website: Requests entry and the Discover feature page.
