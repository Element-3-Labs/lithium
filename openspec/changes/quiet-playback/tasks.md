## 1. Playback
- [x] 1.1 Apple TV: drop the loaded-ahead watch; reopen only on a 15 s wait or an error
- [x] 1.2 Web and Apple TV: "Reconnecting…" only after 5 s of failed checks (two at least)

## 2. Quiet controls
- [x] 2.1 `QUIET_MS` (15 s) in core; skips use it
- [x] 2.2 Web: `quiet` player for the next episode (title page), controls hidden, no reveal on focus while quiet
- [x] 2.3 Apple TV: `quiet=1` for the next episode, controls hidden at start

## 3. Checks
- [x] 3.1 e2e `apps/web/tests/e2e/player.mjs`: the next episode opens with the controls hidden (fails without the fix)
- [x] 3.2 e2e `skip-intro.mjs`, `playback-stuck.mjs`, `playback-offline.mjs` pass
- [ ] 3.3 Apple TV simulator: an episode plays to its end without a reopen; the next one opens with the controls hidden
