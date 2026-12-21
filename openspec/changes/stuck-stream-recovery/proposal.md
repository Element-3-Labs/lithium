## Why
On an Apple TV reaching its server through a reverse proxy, a film showed "Reconnecting…" every few minutes after 40 minutes. The server answered every request in under a millisecond: one segment request was lost on the way and never answered. Apple's player waits on it while its buffer (about 2 minutes) plays out, and the app only reacted 15 s after the picture stopped.

Separately, the server's local-network address (`/cast/lan`, and the address casting devices get) gave port 80 when the request came through a domain behind a proxy: the proxy's port, not Lithium's.

## What Changes
- While a converted stream plays, the player watches what it has loaded. Nothing more loaded for 20 s, with more to load, means a lost request: the stream opens again where it is, while the buffer still plays, instead of waiting for it to run dry. Shared in core (`loadWatch`), used by the Apple TV player and the web player (every app built on it) for converted streams; a file played directly is left alone (browsers stop loading one for minutes once they have enough).
- The local-network address uses the port the server listens on when the request's `Host` has none.

## Capabilities
### New Capabilities
### Modified Capabilities
- `streaming`: a stream that stops loading opens again.

## Impact
- Shared: `packages/core/src/playerTime.ts` (`loadWatch`, `LOAD_STUCK_MS`), with tests.
- Apple TV: `app/play/[file].tsx`. Web: `components/MediaPlayer.tsx`.
- Server: `api/cast.rs` (`lan_base` takes the listening port), `api/stream.rs`.
- e2e: `apps/web/tests/e2e/playback-stuck.mjs` (new). Website: the catalog's "Plays through a bad connection", the streaming feature page.
