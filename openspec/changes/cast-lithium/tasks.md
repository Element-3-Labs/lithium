# Tasks

## 1. Targeted events and receivers (server)
- [ ] 1.1 `EventBus::publish_to(sessions, …)`. The events socket takes `CurrentUser` and delivers a targeted event only to the named sessions. Verify with an integration test in a new `tests/it/cast.rs`: two device sessions connected, a targeted event reaches one only, and a broadcast reaches both.
- [ ] 1.2 Receiver announcements on the socket into `cast::Receivers` (counted per session, gone when the last socket closes), and `GET /cast/receivers`, household-only for local accounts. Verify with tests: a local account lists another local account's TV, a friend gets an empty list, closing the socket removes the receiver.

## 2. Play, state and control (server)
- [ ] 2.1 Factor `start_file(state, &CurrentUser, file_id, request)` out of `api/stream.rs` `start`, and `record_progress` out of `api/playback.rs`, without changing behaviour. Verify that the playback and progress test modules pass unchanged.
- [ ] 2.2 `POST /cast/{receiver}/play` (checks, grant, `cast.play`) and `POST /cast/grants/{grant}/playback` (the session runs as the caster). Verify with tests: a cast movie starts on the receiver's session with the caster's user; an age-limited caster gets `404`; another session can't use the grant; a remote account gets `403`.
- [ ] 2.3 `PUT /cast/state` (progress for the caster, relayed as `cast.state`, last state in the receivers list, grant lifetime) and `POST /cast/{receiver}/control` (caster only, relayed as `cast.control`). Verify with tests: the reported position becomes the caster's progress and not the receiver's; pause is relayed to the receiver; Robin's control gets `403`; stop ends the grant.
- [ ] 2.4 Run `pnpm generate:api` and verify `pnpm typecheck`.

## 3. Web
- [ ] 3.1 `lib/cast.ts` (store, API calls) and `useCastReceiver()`: announcing per server socket, the "Allow casting to this screen" setting (on in shells, off in browsers), and opening `MediaPlayer` in cast mode on `cast.play`: grant playback, state reports, `cast.control` applied, "Cast from …" shown. Verify with unit tests for the default-setting logic and the state throttling, and `pnpm typecheck`.
- [ ] 3.2 `CastButton` and `CastPicker` in player controls and title headers (shown only when another receiver exists). Casting from the player hands over at the current position. Verify with `pnpm typecheck` and by hand with the keyboard.
- [ ] 3.3 `CastBar` remote (title, receiver, seek bar, play/pause, audio and subtitles, volume, Stop, "isn't answering" after 15 seconds), D-pad usable. Verify with e2e `apps/web/tests/e2e/cast.mjs` (Chrome, two contexts as two local accounts):
  - the receiver tab allows casting;
  - the other casts a movie;
  - the receiver plays from the right position;
  - pause, seek and subtitles from the bar take effect;
  - stop closes it, and the caster's progress is saved;
  - a friend account sees no receivers.

## 4. Apple TV
- [ ] 4.1 An event client in `apps/appletv` announcing as `tv`; on `cast.play` it opens its player through the grant, reports state, and applies `cast.control`. Verify with `pnpm typecheck` and a manual check in the tvOS simulator, casting from the web UI.

## 5. Checks
- [ ] 5.1 Full pre-commit checks (`cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`, `pnpm typecheck && pnpm test`) and `/impeccable audit` on the picker and the remote bar. Verify that all pass.
