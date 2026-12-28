## Why

On 27 December, an Apple TV on the same network as its server showed a spinner mid-episode, then played nothing at all. The server's log gives five causes. An agent asked for a server update, and the server restarted under the episode. The restart deleted the stream the TV was playing, and the TV went on asking for it (412 times) until its ten minutes ran out. After the app had been put away, Play opened a new stream every second, over 200 of them, and played none: tvOS had closed the read-ahead cache the player reads from. Subtitles inside a film took about 20 s to come, as the server reads the whole file first. And requests left behind by closed players kept a desktop app waiting about 11 s for the next film.

## What Changes

- **An update never cuts someone watching.** Asked for from About or by an agent, it waits until nobody plays anything. About says who it waits for, and offers "Update now".
- **A converted stream survives a restart.** Once its conversion is finished, the restarted server serves it again at the same address.
- **Players notice a lost stream.** The read-ahead cache (Apple TV, iPhone) stops asking for a stream the server no longer has, plays what it holds, and the app opens a new one before that runs out. Android TV opens it again where it was, instead of closing with an error.
- **Play works after leaving the app.** The cache is checked when the app comes back and before each film, and listens again if it was closed. A stream that never plays is opened again after growing waits, then without the cache.
- **Skips stay in the stream** on Apple TV, iPhone and Safari once its conversion is finished, instead of starting a new one each time.
- **Subtitles come early.** The lines around the position come first, the rest once read. The next episode's are read while this one plays. A track's timing no longer waits for its text.
- **Closed players let go** of their requests, on the web and desktop.
- **The log keeps the evidence**: a wait on a stream that's gone, and what an agent asked to change.

## Non-goals

- Keeping a conversion that a restart interrupts: the player opens a new one.
- The Lithium Server app's own automatic updates, which already waited for a quiet moment.

## Capabilities

### New Capabilities

### Modified Capabilities
- `streaming`: sessions across restarts, early subtitles, reported waits.
- `tv-apps`: a lost stream, coming back to the app, skips.
- `client-app`: closed players' requests.
- `about-page`: updates wait for people watching.

## Impact

- Server: `playback/session.rs`, `api/stream.rs`, `api/subtitle_timing.rs`, `api/server_update.rs`, `api/manager.rs`, `mcp.rs`. `POST /server/update` takes `now` and can answer `waiting`; `GET /playback/{session}/subtitles/{name}` takes `at`.
- `ReadAhead.swift` (Apple TV and iPhone), the Apple TV player, `MediaPlayer.tsx` (web, desktop, iPhone, Android, TVs), `PlayerActivity.java`, the Lithium Server app's updater.
- Apple TV has no About page with server updates: no change there.
