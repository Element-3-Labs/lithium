## Why

MusicBrainz is often busy: it sheds load globally, searches first, and a browser can't send the User-Agent it asks clients for. Each app calls it on its own, paced at one a second, so a busy hour shows "MusicBrainz didn't answer" on every device for the same search. Deezer was considered and dropped (its terms forbid this use).

## What Changes

- The server gets `GET /musicbrainz?path=…` (signed-in people): it passes on MusicBrainz's searches and lookups of release groups, releases and artists, with Lithium's User-Agent, at the pace and with the retries its own matching uses, and keeps each answer six hours, shared between every device.
- The apps (web and every shell built on it, Apple TV) ask MusicBrainz through their signed-in server; with a server too old to offer it, or none, they call MusicBrainz as today.

## Capabilities

### New Capabilities

### Modified Capabilities
- `discover`: MusicBrainz reads go through the signed-in server.

## Impact

- Server: new `api/musicbrainz.rs`, the OpenAPI document and the generated `api-client`.
- `packages/core/src/discover/musicbrainz.ts`, `tmdb.ts` (provider settings); web `lib/discover/configure.ts`; Apple TV `lib/discover.ts`.
- No new setting, nothing to configure. Cover Art Archive images still load directly.
