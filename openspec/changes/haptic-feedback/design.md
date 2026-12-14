## Context

`apps/web/src/lib/haptics.ts` already has `tap()`:
- **iPhone app:** calls the native `Haptic` plugin (`SceneDelegate.swift`, a light `UIImpactFeedbackGenerator`), because iOS web views can't vibrate.
- **Android app, not on a TV:** calls `navigator.vibrate(10)`. The `VIBRATE` permission is already in the manifest.

`installTileTaps()` adds one `click` listener on the window, in the capture phase, and taps when the target is inside `[data-media]`. `Default.tsx` installs it.

Device settings follow `lib/navSound.ts`: a `createStore` holding a boolean, kept in `localStorage`, on unless it says `off`. A `*Switch` in `components/settings/DeviceControls.tsx` shows it, and a `Row` in `pages/settings/appearance.tsx` holds the switch.

## Goals / Non-Goals

**Goals:** a single listener for every control; one setting shared by every tap; no native change.

**Non-Goals:** per-component code, such as adding `tap()` calls to `Button` or `Switch`. Also no tap on `pointerdown`.

## Decisions

1. **One delegated `click` listener, matched by role, replaces the tile listener.** It is a capture-phase listener on the window, like today's. It taps when `event.target.closest(CONTROLS)` finds an element. `CONTROLS` is:
   ```
   button, a[href], summary, select, input[type=checkbox], input[type=radio], label[for],
   [role=button], [role=switch], [role=checkbox], [role=radio], [role=tab], [role=menuitem],
   [role=menuitemcheckbox], [role=menuitemradio], [role=option], [data-media]
   ```
   It skips an element that is disabled: `:disabled`, or a match for `[aria-disabled=true]`.
   - Why: shadcn/Radix render every control with a native element or an ARIA role, so the roles reach every control without touching any component, including ones added later.
   - Alternative rejected: calling `tap()` inside each component (Button, Switch, Tabs, menu items). That spreads it over many files and misses plain `<a>` and native inputs.
   - Why `click`: on touch, `click` fires once per real press, after the finger lifts. It doesn't fire for a scroll or a cancelled press, so taps follow what was actually activated.

2. **The setting lives in `haptics.ts`** as `hapticFeedback` (a store) and `setHapticFeedback(on)`, written like `navSound`. The key is `lithium-haptics`, the value `on`/`off`, and a missing value means on.
   - `tap()` checks the store first. So the switch also governs every other caller of `tap()`, now or later.
   - `setHapticFeedback(true)` taps once, the way `setNavSound(true)` ticks once.

3. **`hasHaptics()`** returns true when `shell()` is `{platform: 'ios'}`, or `{platform: 'android', tv: false}`. Both `tap()` and the Appearance page use it, so the switch shows exactly where a tap can happen. Apple TV runs `apps/appletv`, not this web UI, so nothing changes there.

4. **Appearance:** add `<Row id="haptics-heading" title="Haptic feedback" hint="A light tap in your hand when you press a button, a tile or a link.">` with `<HapticsSwitch/>`. It sits after Navigation sound, and only when `hasHaptics()`. The card summary adds `haptics`, to read for example "Floating · sound · haptics".

## Risks / Trade-offs

- [Risk] A press that opens a native dialog (a file picker, a select) could tap twice, once for the `label` and once for the `input` it forwards to. → `label[for]` and its input each fire a `click`. Counting one press per *trusted* event isn't reliable, so instead the listener taps at most once every 50 ms.
- [Risk] A tap on every press could feel like too much. → It is the lightest impact, the switch turns it off, and the user chose all controls.
- [Trade-off] A custom control with no role (a `div onClick`) won't tap. Such a control is already an accessibility bug, so giving it a role fixes both.
