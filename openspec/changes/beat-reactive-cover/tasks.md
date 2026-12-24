# Tasks

## 1. Shared motion model

- [x] 1.1 Add `packages/core/src/membrane.ts` (`createMembrane()`: peak-follower gain, damped spring, on/off envelope; export from `index.ts`) with `membrane.test.ts`: rest at 1 with no level, a bass pulse overshoots then settles, scale stays within 1–1.06, quiet and loud inputs give a similar swing, pausing glides back to 1. Verify: `pnpm --filter core exec vitest run src/membrane.test.ts`

## 2. Web audio: listen-only branch, routed volume

- [x] 2.1 In `apps/web/src/lib/equalizer.ts`, factor `route(element)` out of `applyCurve` (same guards), add `listenBass` / `bassLevel` (a lowpass → analyser branch, never connected to the destination), and add `volumeOf` / `setVolume`. Unit test with a mocked AudioContext: `listenBass` builds a flat chain with the analyser off the output path, and `applyCurve` with a flat curve still leaves an unrouted element alone. Verify: `pnpm --filter web exec vitest run src/lib/equalizer.test.ts`
- [x] 2.2 `apps/web/src/lib/fader.ts`: use `volumeOf` / `setVolume`, so a routed song's crossfade fades in WebKit. Verify: the fader unit test (routed and unrouted elements), then `node tests/e2e/run.mjs instant-music music equalizer`

## 3. Web full player: switch and animation

- [x] 3.1 Add `apps/web/src/lib/membrane.ts` (per-device store in localStorage, off by default). In `MediaPlayer.tsx`, add `!membrane.get()` to the native-HLS condition and pass `audio` (and the iPhone app's native song id) to `NowPlaying` only for `kind === 'track'`. Verify: `pnpm typecheck`
- [x] 3.2 `components/player/NowPlaying.tsx`: the "React to the music" switch (house `ui/switch`) at the bottom right of the playing cover, shown on hover, focus-within and touch screens with a 200 ms fade, and hidden without a level source. Add the rAF loop that writes the membrane scale to the playing cover only while open and on. Verify: new e2e `apps/web/tests/e2e/now-playing-membrane.mjs` (hover shows the switch; on → the scale varies while playing; pause → it returns to 1; reload → still on; reachable and togglable by keyboard; no switch for a video or while controlling another app) passes with `node tests/e2e/run.mjs now-playing-membrane now-playing now-playing-gestures`
- [x] 3.3 Run `/impeccable audit` and `polish` on the switch placement and fix what they find. Verify: the e2e scripts from 3.2 still pass

## 4. iPhone/iPad app

- [x] 4.1 `apps/ios/ios/App/App/SceneDelegate.swift`: `NativeAudioPlugin.startBass` / `stopBass` with a read-only `MTAudioProcessingTap` (lowpass + RMS, at most 60 `bass` events a second; `shortcut:` comment on HLS). In `apps/web/src/lib/nativeAudio.ts`, add the methods and the `bass` listener, and feed them to `NowPlaying` as its level source. Verify: `node tests/e2e/run.mjs iphone-music equalizer-iphone iphone-membrane` (the new `iphone-membrane.mjs` walks it in the iOS simulator: an original file moves the cover while the song keeps time, a converted one plays as before with no switch)

## 5. Apple TV app

- [x] 5.1 Add the local Expo module `apps/appletv/modules/bass-tap` (an `RNVAVPlayerPlugin` that taps each player's current item while JS observes; an `onBass` event). Verify: `npx expo prebuild` and the tvOS simulator build succeed
- [ ] 5.2 `apps/appletv/src/components/music/NowPlaying.tsx`: an `Animated.View` cover driven by `createMembrane()` from `onBass`, and a focusable house `Switch` at the bottom right of the cover (dim until focused), stored per device like `src/lib/navSound.ts`. Verify: `pnpm typecheck`; in the tvOS simulator, driven by app commands, toggle with the remote: the cover moves with a direct song, stays still with a converted one, and playback is unchanged

## 6. Website

- [ ] 6.1 Add a "React to the music" entry to `apps/site/src/data/catalog.ts` and a point to `apps/site/src/content/media/music.yaml`. Verify: `pnpm --filter site build`

## 7. Integration

- [ ] 7.1 Pre-commit checks: `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo nextest run`, then `pnpm typecheck && pnpm test`; then every e2e script the change touches: `cd apps/web && node tests/e2e/run.mjs now-playing-membrane equalizer equalizer-iphone now-playing now-playing-gestures music instant-music iphone-music player`
