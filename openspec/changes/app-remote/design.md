## Context
Open apps already report to the server and take commands, for agents:
- the in-memory `Apps` registry in `api/apps.rs`;
- `GET /apps` and `POST /apps/{id}/command`, which waits up to 10 s for the app's `reply` on its event socket;
- `useAgentControl` and `runCommand` in `apps/web/src/lib/agentControl.ts`.

The events socket accepts `app` reports only from `controllable` sessions (`events.rs`: a local account with `scope.is_none()`, so a signed-in device, not a token). Today an app reports only while "Let agents control this app" is on. Its `now_playing` is a string, and player commands go to `playerForAgent` (`lib/voice.ts`), which drives only the music queue.

Both players already describe what they play as a `NowPlaying` (`lib/mediaSession.ts`: title, subtitle, poster, paused, position, duration, toggle, seek, next, previous, stop). It is passed to `useMediaSession` and kept in the private `desktopNow`.

Casting (`lib/cast.ts`, `CastBar`) controls a video you cast yourself, and is not changed here.

## Goals / Non-Goals
**Goals:**
- One registry and one command path for both agents and people.
- A structured `playing` report.
- Player commands that work on video too.
- Moving a music queue between apps.
- A Remote panel the desktop tray can embed.

**Non-Goals:** see the proposal (friends' apps, track choice, video queues, the tray).

## Decisions
1. **Reuse `/apps` instead of extending casting.**
   - Casting is about one title running *as the caster* on a screen, with grants.
   - The remote is about your own apps' own playback.
   - `Apps` already has per-session reports, targeted delivery and replies. Only its gate changes.
2. **Who is asking, people or agents.** The request's `CurrentUser.scope` decides:
   - `None` is a signed-in device, so a person;
   - `Some(_)` is a token, so an agent.
   - A person may command only `user_id == current.user.id`. `sees_all` (admins see everyone's apps) stays for tokens only.
   - The `app.command` event carries `from: "app" | "agent"`. The client refuses `agent` while its agent setting is off, so the server needs no copy of that setting. The report's `agents` flag is only so `list_apps`/MCP can say why an app refuses.
   - `GET /apps` from a device session lists only that person's apps, which also keeps the panel simple.
3. **Always report; the setting gates agents only.**
   - `useAgentControl` stops calling `reportApp(null)` when agents are off.
   - The agent chip (`AgentControl.tsx`) shows only for `from: "agent"`.
   - A command from another app shows a toast: "Paused from Office Mac".
4. **`nowPlaying` store.** `lib/mediaSession.ts` exports `nowPlaying = createStore<NowPlaying | null>(null)`.
   - Both players already build the object: `useMediaSession` sets it, and clears it on unmount.
   - `NowPlaying` gains:
     - `ref` and `kind`;
     - `volume` and `setVolume`;
     - `queueRefs` and `index`, for music, read from `queue` in `QueuePlayer`.
   - `desktopNow` becomes `nowPlaying.get()`. The tray change will mirror this store to Rust.
5. **Position without chatter.** The report has `position` and `at` (epoch ms). Reports go out on discrete changes: item, paused, a seek (a jump of more than 3 s from what was expected), volume. The panel shows `position + (now - at)/1000` while playing; `cast.ts`'s `livePosition` does the same, so reuse it. Clock skew between devices is ignored: the server stamps `at` on receipt when the app's own `at` is more than 5 s off.
6. **`app.report` fan-out.**
   - On `Apps::report` and `withdraw`, publish `app.report {id, report}` to the person's other live sessions. Their ids come from the same `live` map (sessions with the same `user_id`, minus the sender).
   - That covers only sessions that report, so a session is listed only while it is connected. That's what we want.
7. **Commands validated on the server.** `Player` stays `{command}` and gains optional `position`, `level` and `index`. One variant keeps MCP's `app_player` simple, and `validate()` checks the value for each command:
   - `seek`: position ≥ 0;
   - `volume`: level 0 to 1;
   - `jump`: index ≥ 0.

   `Play {items: Vec<String> (1..=500, each 1..=200 chars), index < items.len(), position ≥ 0}` is new.
8. **Moving playback.**
   - Refs are the server's item ids. `POST /items/playable {ids}` turns them back into queue entries (album and artist included), in order, through the same visibility check as everything else. Items the person may not see are left out.
   - Send here (music): read the remote report's `queue` refs, call `queue.playNow` locally from `index` at the extrapolated position, then send `pause` to the remote.
   - Send to (music): `POST /apps/{id}/command {type: play, ...}` from the local queue, then pause locally once it answers ok.
   - Video:
     - Send to uses `castTo` with the app's receiver. The receiver id is the same device session id as the app id: both are keyed by session.
     - Send here opens the item's player locally at the position, then pauses the remote.
   - The report carries `queue` (refs, at most 500) only for music.
9. **UI.**
   - `components/RemotePanel.tsx`, in a `Sheet` (the house component). It lists the apps from `GET /apps` (filter `!self`), kept live by `app.report`, and one app shows a controls view.
   - It reuses `Scrubber` (`components/player/Scrubber`) and the volume control `CastBar` uses. If `CastBar`'s controls pull out cleanly, they become a shared `RemoteControls` used by both.
   - The open state lives in a store, `remotePanel` (like `castPickerOpen`), so the palette, `AppNav` and `QueuePlayer` can open it.
   - The panel's first app tile is marked `data-arrival`.

## Risks / Trade-offs
- **[Reporting with agents off sends a little more traffic]**: one small message per change, only to the person's own sessions. Accepted.
- **[Two apps fight over the same queue]**: "Send here" pauses the source, but each app keeps its own queue, so nothing is synced afterwards. Accepted; a shared queue would be a different feature.
- **[A command arrives while a video is still loading]**: the app answers `ok: false` ("Still loading"), and the panel shows the answer.
- **[A remote with an old version]**: commands it doesn't know are answered `ok: false` by `runCommand`'s default case. Add one, since today's switch is exhaustive on the old type.

## Migration Plan
No stored data changes. Old apps keep working: they just don't send `playing`, and the panel shows "Update this app to control it" for a report without `playing` that does have `now_playing`.
