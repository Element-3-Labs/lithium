# Design

## Context
See proposal.md for why. What exists (server paths under `crates/lithium-server/src`):

- **The event stream:** `events.rs` `EventBus` broadcasts every event to every socket.
  - The socket route sits behind the auth middleware (in `api/mod.rs`'s `private` router), but the handler doesn't take the user.
  - Client messages are read and ignored ("reserved for later").
- **Signed-in requests:** `CurrentUser { user, session_id }` carries the device session; `UserKind` tells local from remote (friend) accounts.
- **Playback:**
  - `api/stream.rs` `start` (by file) checks visibility with `visible_file(state, current, id)`, decides with the device's capabilities, and calls `transcoder.start(user_id, file_id, …)`.
  - Session URLs are capabilities (authorized by the session id).
  - Progress is `PUT /items/{id}/progress` for the signed-in user (`api/playback.rs`).
- **Web:**
  - `lib/events.ts` holds one socket per signed-in server (bearer subprotocol), and `useEvents` dispatches by type.
  - `lib/connection.ts` `shell()` tells desktop and TV shells apart.
  - `MediaPlayer` plays a file id (or a download, or a streamed item), and the music `QueuePlayer` bar is the model for a bottom bar.
- **Apple TV app** (`apps/appletv`): no event socket today. It shares `packages/core` (API and capabilities).

## Goals / Non-Goals
**Goals:**
- No new transport: casting rides the event socket and plain HTTP.
- Nothing playable is handed to another account's device without the caster's rights.
- A receiver needs no new permissions.

**Non-Goals:**
- Persisting receivers or casts across server restarts: a restart drops them, and receivers re-announce on reconnect.

## Decisions
1. **Targeted events on their own channel.**
   - `EventBus` keeps its broadcast channel, which the server's own listeners also subscribe to, unchanged, and gains a second channel of `(sessions, message)` that only client sockets read. `publish_to(sessions, kind, data)` sends on it.
   - The socket handler takes `CurrentUser` and forwards a targeted message only when its own `session_id` is named.
   - A targeted event's order relative to broadcasts isn't kept (they travel apart); nothing depends on it.
   - Alternative rejected: one channel of `(Option<targets>, message)`. It changes the message type for every internal subscriber (analysis, the monitor, tests).
2. **Receivers in memory** (`cast::Receivers`, in `AppState`).
   - The socket loop reads `{"type":"receiver","data":{…}}`: on an announcement it inserts `session_id → {name, kind, user_id, connected}`; it removes the entry on withdrawal or when the socket closes.
   - Several sockets of one session (two tabs) are counted, and the receiver goes when the last closes.
   - The name comes from the session's own name (`sessions.name`). The announcement's `kind` is `tv | desktop | browser`, and bad values are ignored.
   - Listing filters on the caller being local, and on the receivers' users being local (joined through `users.kind`).
   - The "gone within 60 seconds" rule comes from the existing ping and pong timeout closing dead sockets.
3. **The cast grant, so playback belongs to the caster.**
   - `POST /cast/{receiver}/play`: checks the caller is local, the receiver is listed, and the item is visible to the caller (the same `visible_item` and its files as the title page). It picks the item's file the way the title page does (the first file), or stream mode for a streaming library's title, once that change is merged.
   - It then creates an in-memory grant `{id (random 128-bit), caster user id, caster session, item, file, receiver session, expires +10 min}`, and publishes `cast.play` to the receiver session with the grant id, item summary, start, tracks and the caster's device name.
   - `POST /cast/grants/{grant}/playback` (the receiver's own session; it must be the grant's receiver) runs the existing start logic with a `CurrentUser` built for the caster: the caster's `User` loaded by id, `session_id` set to the caster's session.
     - So access, age limit, audio language and the transcoder's user are the caster's.
     - The existing `start` is refactored into `start_file(state, &CurrentUser, file_id, request)`, used by both.
   - Alternative rejected: handing the receiver a caster token. That gives a device full rights on another account.
4. **State and progress.**
   - `PUT /cast/state` (the receiver's session) carries the grant id and the state.
   - The server records progress for the caster, through the same function `PUT /items/{id}/progress` uses, factored as `record_progress(db, user_id, item_id, position, duration)`. It does so at most every 10 seconds, and on pause or stop, as the player already throttles.
   - It relays `cast.state` to the caster's session, and remembers the last state for the receivers list.
   - A grant stays alive past 10 minutes while state keeps coming; it ends on stop, or after 60 seconds without state.
5. **Control:** `POST /cast/{receiver}/control` must come from the caster's own session (or another device of the caster's account). It is relayed as `cast.control`; the receiver applies it with the player functions it already has (toggle, seek, tracks, volume, close).
6. **Web:**
   - **`lib/cast.ts`:** a store of `{receiver, grant, item, server, state}`, with the API calls `castTo`, `control` and `stopCasting`.
   - **The receiver:** a `useCastReceiver()` mounted once in the app shell.
     - It announces on each server socket when allowed. The setting is in `localStorage`, defaulting to on for `shell()` (TV or desktop) and off in browsers.
     - On `cast.play`, it opens a `MediaPlayer` in a new `cast` mode: it starts through the grant, reports state via `/cast/state` instead of the progress endpoint, and applies `cast.control`.
   - **The sender:** `CastButton` (lucide `Cast`) in `player/Controls` and the title header opens `CastPicker` (Dialog, `Choice`-style list, D-pad). `CastBar` sits beside the music bar's slot, built from the same pieces (`Scrubber`, track menus).
7. **Apple TV:** a small event client in `apps/appletv` (React Native `WebSocket` with the same subprotocols), announcing itself as `tv`. On `cast.play` it navigates to its player with the grant playback call, and it reports state. Shared request and response types come from `packages/api-client`.

## Risks / Trade-offs
- **[A receiver's state is in memory]** A server restart drops casts mid-play: the receiver keeps playing, but its state reports start failing (unknown grant), so it shows "Cast ended" and keeps playing locally. Accepted.
- **[Grant leaks]** A grant only starts playback of one item for one receiver session within 10 minutes, and it's useless to any other session.
- **[Targeted filtering cost]** Every socket checks each event's target list. That's negligible: targeted events are rare and carry 1–2 ids.
- **[Two people control one screen]** Only the caster's account may control it. Another member casting takes the screen over, and the previous caster's bar ends with "Now playing something else".

## Migration Plan
No database change: receivers, grants and casts live in memory. Deploying and rolling back are plain.
