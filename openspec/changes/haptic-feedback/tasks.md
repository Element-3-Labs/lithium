## 1. Taps on every control, with a device setting

- [x] 1.1 In `apps/web/src/lib/haptics.ts`:
  - add `hasHaptics()` (the iOS app, or the Android app not on a TV)
  - add the `hapticFeedback` store and `setHapticFeedback(on)`, on the `navSound.ts` pattern: key `lithium-haptics`, on unless `off`, and turning it on taps once
  - make `tap()` do nothing when the setting is off or `hasHaptics()` is false

  Verify: the unit tests in 1.3 cover on, off, kept across a reload, and no tap in a browser or on a TV.
- [x] 1.2 Replace `installTileTaps` with `installControlTaps`. It keeps the capture-phase `click` listener and the `CONTROLS` selector from design.md, skips disabled controls, and taps at most once every 50 ms. Switch `apps/web/src/layouts/Default.tsx` over to it.

  Verify: the unit tests in 1.3 cover a button, a link, a switch, a tile, text (no tap), a disabled button (no tap), and a label with its checkbox (one tap).
- [x] 1.3 Extend `apps/web/tests/haptics.test.ts` with the cases from 1.1 and 1.2, then run `pnpm --filter web exec vitest run tests/haptics.test.ts`: it passes.

## 2. The Appearance switch

- [x] 2.1 Add `HapticsSwitch` to `apps/web/src/components/settings/DeviceControls.tsx`, labelled by `haptics-heading`.
  - In `apps/web/src/pages/settings/appearance.tsx`, add the "Haptic feedback" row after Navigation sound, only when `hasHaptics()`, and add "haptics" to the Look and feel summary when it is on.
  - Verify: `pnpm typecheck` passes. In Chrome's phone emulation with an Android `lithiumShell`, the row shows and the switch works with touch and keyboard. With no shell, the row is absent.
- [x] 2.2 Add the e2e script `apps/web/tests/e2e/haptics.mjs`, modelled on `phone-apps.mjs`. In Chrome's phone emulation with an Android phone `lithiumShell`, and `navigator.vibrate` recorded through an init script, it checks:
  1. haptics are on by default, and pressing a button, a link, a poster and a switch vibrates once each;
  2. pressing text doesn't vibrate;
  3. turning Haptic feedback off in Appearance stops every vibration, and it stays off after a reload;
  4. turning it on vibrates once;
  5. a TV shell (`android`, `tv: true`) and a plain browser show no switch.

  Verify: `cd apps/web && node tests/e2e/run.mjs haptics` passes.
- [ ] 2.3 Run `node tests/e2e/run.mjs phone-apps appletv-parity` to check that the phone apps and the TV-mode Appearance page are unchanged: both pass.

## 3. On a real device

- [ ] 3.1 Build the iPhone app (`pnpm sync` in `apps/ios`, then build in Xcode) and the Android app, install them on a phone, and check by hand:
  - a button, a tab, a poster and a link each tap once;
  - scrolling doesn't tap;
  - the switch turns the taps off and back on.

  Record the result in the PR.
