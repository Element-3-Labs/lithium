# Tasks

## 1. Server: logs on disk

- [x] 1.1 `crates/lithium-server/src/logfiles.rs`: the writer thread (bounded channel, one file per local day, deletes files of more than 14 days at start and at each new day), `days(dir)` and `read(dir, day)`; `BufferLayer` sends each INFO+ line (with span fields) to it; `init_logging` starts it in `<data_dir>/logs`. Unit tests: rotation by day, pruning, reading skips a broken line. Verify: `cargo nextest run -E 'test(/logfiles/)'`
- [x] 1.2 `api/logs.rs`: `GET /server/logs/days`, and `day` on `GET /server/logs` (admins). Integration test in `tests/it/`: an admin reads a day written to the data folder, a user gets 403, a bad day 400. Verify: `cargo nextest run -E 'test(/logs/)'`

## 2. Server: wait reports

- [x] 2.1 `POST /playback/{session}/waits` in `api/stream.rs`: validates the body, logs a WARN (stall) or INFO (start, seek) with the session's file, user, method and the request's `Host`; 404 for an unknown session. Integration test. Verify: `cargo nextest run -E 'test(/waits/)'`

- [x] 2.2 `share/mod.rs`: `Reader` keeps its path; opening a reader or a `read_at` over 2 s logs a WARN (host, file, ms). Unit test with a slow fake is not possible on `smb2`: covered by a `tests/it` share test with a delayed stub if one exists, else by the warn helper's unit test (threshold logic). Verify: `cargo nextest run -E 'test(/share/)'`

## 3. Players report

- [x] 3.1 Web `MediaPlayer.tsx`: time each wait (kind from started/seeking, `ahead` from the buffered range), send it when playback goes on or the stream is reopened. Unit test of the kind/ahead logic. Verify: `pnpm --filter web exec vitest run`
- [x] 3.2 Apple TV `app/play/[file].tsx`: the same from `onLoading` / `loaded`, sent with `fetch` to the session's server. Verify: `pnpm --filter appletv exec vitest run`, `pnpm typecheck`
- [x] 3.3 Android `PlayerActivity.java`: STATE_BUFFERING → STATE_READY timed, posted to `<stream base>/waits`. Verify: `./gradlew :app:compileDebugJavaWithJavac` (JAVA_HOME=openjdk@21)

## 4. Logs page

- [x] 4.1 Logs page day choice ("Live" + the days kept); a past day loaded once. e2e: `apps/web/tests/e2e/logs.mjs` chooses a past day written to the server's data folder and finds its lines, and a stall made in the player (`apps/web/tests/e2e/player-waits.mjs`: throttled segments in Chrome) shows as a warning on the Logs page. Verify: `cd apps/web && node tests/e2e/run.mjs logs player-waits`

## 5. Website and checks

- [x] 5.1 Website: the server/Logs point says lines are kept 14 days; catalog entry updated. Verify: `pnpm --filter site build`
- [ ] 5.2 Pre-commit checks: `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`, `pnpm typecheck && pnpm test`
