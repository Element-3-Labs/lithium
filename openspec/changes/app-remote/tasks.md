# Tasks

## 1. Server: reports, commands, rules

- [x] 1.1 `api/apps.rs`: add `AppReport.playing` and `agents`.
  - `playing` holds ref, title, subtitle, poster, kind, position, at, duration, paused, volume, can next/previous/seek, and queue refs (music, at most 500).
  - The server stamps `at` when the app's own value is more than 5 s off.
  - Verify: a unit test of the stamp rule; `cargo nextest run -E 'test(/apps/)'`.
- [x] 1.2 Rules for who may command which app.
  - A device session (`scope` None) lists and commands only its person's apps; tokens keep `sees_all`.
  - `app.command` carries `from: "app" | "agent"`.
  - Verify: integration tests in `tests/it/apps.rs`: an admin's device gets `404` on Sam's app; an admin token still lists every account's apps.
- [x] 1.3 New commands and their validation.
  - `Player` gains `toggle`, `seek {position}`, `volume {level}` and `jump {index}`.
  - New `Play {items, index, position}`.
  - MCP's `app_player` takes the new controls.
  - `POST /items/playable {ids}` turns a moved queue's item ids back into queue entries, in order, leaving out what the person may not see (tested in `tests/it/playable.rs`).
  - Verify: tests for each `400` (volume 3, negative seek, index past the items, 501 items) and a valid round trip through a test app socket.
- [x] 1.4 The `app.report` event goes to the person's other reporting sessions on each report and on withdraw (with a `null` report).
  - Verify: an integration test with two sessions of Alex and one of Sam: Alex's second session gets the event and Sam gets nothing.
- [x] 1.5 Regenerate the OpenAPI schema and `packages/api-client`.
  - Verify: `pnpm typecheck` passes.

## 2. Web: what plays, and obeying commands

- [x] 2.1 `lib/mediaSession.ts`: the `nowPlaying` store replaces `desktopNow`.
  - `NowPlaying` gains `ref`, `kind`, `volume`, `setVolume`, `queueRefs` and `index`.
  - `QueuePlayer.tsx` and `MediaPlayer.tsx` fill them.
  - Verify: vitest of the seek detection (`jumped`, `tests/mediaSession.test.ts`); the store being set and cleared is covered by the e2e (3.4), since the web tests don't render components. The Mac's Now Playing keeps its own `desktopNow` (unchanged), which the tray change will fold into this store.
- [x] 2.2 `lib/agentControl.ts`:
  - reports are sent always, with `playing` and `agents`, and again on discrete changes (item, paused, a seek of more than 3 s, volume);
  - player commands act through `nowPlaying` (video included); `play` calls `queue.playNow`; a default case answers unknown commands `ok: false`;
  - agent commands are refused while the agent setting is off.
  - Verify: vitest `runCommand` cases for seek, volume, jump, toggle with nothing playing, play, an agent command with agents off, and an unknown type.
- [x] 2.3 `AgentControl.tsx` shows its chip only for agents; a command from another app shows a toast naming that app ("Paused from Office Mac").
  - Verify: vitest of the from → chip/toast choice.

## 3. Web: the Remote panel

- [x] 3.1 `components/RemotePanel.tsx` in a `Sheet`, opened through the `remotePanel` store.
  - The list of your other apps is live through `app.report`, with a moving position (`livePosition`), "Nothing playing", and "Update this app to control it".
  - The controls view has play/pause, scrubber, previous/next and volume, and shows an answer that isn't ok. Pull a shared `RemoteControls` out of `CastBar` if it fits.
  - Verify: vitest of the list's merge of `app.report` events.
  - A command's answer (which carries the app's report) updates the panel at once, before the next `app.report`.
- [x] 3.2 "Send here" and "Send to…" (removed in 3.7):
  - music moves through `play` and `queue.playNow`;
  - video goes through `castTo` (send to) or by opening the player at the position (send here);
  - the source is paused afterwards.
  - Verify: vitest with a mocked API showing the order of calls (start first, then pause the source) and no pause when starting fails.
- [ ] 3.3 Ways in:
  - a Devices button in `AppNav`, shown only while another app is open;
  - the palette action "Control another app";
  - a "Your other apps" button in every player (3.6).
  - The first app is marked `data-arrival`.
  - Verify: a D-pad walk-through in TV mode, plus `/impeccable audit` on the panel.
  - Done: the ways in, focus on the first app, and the keyboard alone through the e2e (OK opens, OK adjusts the scrubber). Audit done (a too-old app stays focusable with `aria-disabled`). Still to do: the walk-through on a TV app.
- [x] 3.4 End-to-end test `apps/web/tests/e2e/remote.mjs` with two browser contexts of one account: A plays music, B opens the panel, pauses A, seeks A, then plays from its queue.
  - Verify: `BROWSERS=chrome node apps/web/tests/e2e/remote.mjs` passes.

- [x] 3.5 Control from this app's own player:
  - server: `queue` command (move, remove, clear) and its validation;
  - `sameServerSongs` shared by reports, jump, and queue edits; `jump` counts in the report's queue;
  - `controlling` store, `takeControl` and `releaseControl`, release when the app closes;
  - `RemoteBar` ("Controlling <app>") replaces this app's bar; the queue panel edits the other queue; the panel's controls view is gone;
  - Verify: vitest (jump, queue edits) and `remote.mjs` in Chrome (pause, seek, play from the queue, remove).

- [x] 3.6 The same player while controlling, and a picker in every player:
  - `MusicBar` shared by this app's music player and the remote one; a remote video gets the full-screen `Controls`;
  - shuffle and repeat reported (`shuffled`, `repeat`) and set from another app (`queue` shuffle, unshuffle, repeat);
  - `AppPicker` ("Your other apps") in the music bar and the video controls;
  - Settings → Devices: this device's name (`PATCH /me/device`), reported at once.
  - Verify: vitest (shuffle and repeat edits) and `remote.mjs` (the laptop's own player picks the desk).

- [x] 3.7 Simplified to controlling playback and the queue:
  - removed: "Send here", "Send to…", "Play it here", routing Play and Add to queue to the controlled app, and the `queue` add action;
  - the `play` command stays for agents.
  - Verify: vitest, `remote.mjs` in Chrome.

## 4. Docs

- [x] 4.1 Site docs:
  - `apps/site/src/content/docs/casting.md` gets a "Control your other apps" section: the panel, the player while controlling, whose apps;
  - `mcp.md` notes that "Let agents control this app" now gates only agents, plus the new player controls.
  - Verify: `pnpm --filter site build` passes.

## 5. The full-screen player while controlling

- [x] 5.1 `RemoteBar` opens the same full-screen player (`NowPlaying`) for the controlled app's song, from the bar or with N; the accent line marks it, no sleep timer; it closes when control ends or a video plays there. `controlling` moves to `lib/controlling.ts` (no import cycle through the players).
  - Verify: `apps/web/tests/e2e/remote.mjs` opens it, plays and pauses the other app from it, and N opens only it.
