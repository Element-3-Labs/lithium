## 1. Shared skip tally

- [ ] 1.1 `skipTally` and `skipLabel` in `packages/core/src/player.ts`, unit-tested in `packages/core/tests/player.test.ts` (adds up within 800 ms, resets on direction change or after, clamps) — `pnpm --filter @lithium/core test`

## 2. Web player

- [ ] 2.1 `SkipBubble` in the video player; ⟲/⟳ buttons, keys, palette and media session go through one `skip`; hidden controls stay hidden on a skip — vitest `tests/playerKeys.test.ts`
- [ ] 2.2 Media session `seekforward` defaults to 30 s and goes through the skip — `tests/mediaSession.test.ts`
- [ ] 2.3 TV mode: OK with hidden controls toggles and reveals — `tests/playerKeys.test.ts`
- [ ] 2.4 e2e `apps/web/tests/e2e/player.mjs`: the bubble after → with hidden controls, controls stay hidden; TV mode OK with hidden controls pauses — `node tests/e2e/run.mjs player`

## 3. Apple TV video player

- [ ] 3.1 Skip bubble (Overlays), buttons through the remote's skip, no reveal on skips with hidden controls — typecheck, simulator screenshot
- [ ] 3.2 Focus/select as activity; controls stay while the scrubber adjusts — code review (D-pad not drivable)
- [ ] 3.3 "Your other apps" in the top bar; error screen with Try again and Back — simulator screenshot
- [ ] 3.4 Scrubber: sideways focus trapped while adjusting; touch-surface pan while adjusting — code review

## 4. Apple TV music

- [ ] 4.1 Hold Down → bar's Play/Pause; bar traps Left/Right — code review
- [ ] 4.2 Play/Pause one Focusable while loading, focus kept across songs; chevron hint on the focused title; PREVIEW tag; warm next songs — typecheck, simulator screenshot
- [ ] 4.3 Full player: web button order; lyrics with status lines and POST when missing — simulator screenshot
- [ ] 4.4 Queue sheet: focus follows a moved row and Remove's neighbour — code review
- [ ] 4.5 README updated; `pnpm --filter appletv typecheck && pnpm --filter appletv test`
