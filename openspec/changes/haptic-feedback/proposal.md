## Why

In the phone and tablet apps, only a press on a media tile gives a light tap (`apps/web/src/lib/haptics.ts`). Every other button, switch, tab and menu is silent to the hand, so the app feels less native than the system apps around it, and nobody can turn the tap off. PRD §8.1 plans the phone apps as the web UI's phone layout in a Capacitor shell. This change makes that layout feel like a phone app.

## What Changes

- In the iPhone/iPad app and in the Android phone/tablet app, every press on a control gives one light tap. Controls are:
  - buttons and switches,
  - checkboxes and radio buttons,
  - tabs and menu items,
  - list choices,
  - media tiles,
  - links that open a page.

  It is the same tap media tiles already give: the native light impact on iOS, a 10 ms vibration on Android. Disabled controls stay silent.
- A **Haptic feedback** switch is added to Settings → Appearance → Look and feel. It sits next to Navigation sound and its scope is this device. It is **on by default**. Turning it off stops every tap, the media tiles' included. Turning it on gives one tap, so you feel what you chose.
- The switch is shown only in the phone and tablet apps. It is hidden on TVs, on desktop, in browsers, and on Apple TV, which have no vibration.
- The Look and feel card's summary names it ("Haptics") when it is on, in the phone and tablet apps only.

## Non-goals

- Different tap strengths or patterns, for example a "selection" feel for switches or a "success" feel for actions. There is one light tap for every press.
- Taps for gestures: swipes, scrolling, drag to reorder, or the scrubber.
- Vibration in mobile browsers. Chrome on Android could vibrate, but a browser is not an app, and Safari on iPhone can't.
- A sound on tap. Navigation sound stays tied to keys and remotes, as it is today.

## Capabilities

### New Capabilities
- `haptic-feedback`: the light tap felt when you press a control in the phone and tablet apps, and the Appearance switch that turns it off.

### Modified Capabilities
<!-- none: the tile taps and the phone apps are not in a main spec yet (phone-apps is an open change) -->

## Impact

- `apps/web/src/lib/haptics.ts`:
  - The tile taps become control taps.
  - It adds a device setting on the pattern of `navSound.ts`: stored in `localStorage`, on unless turned off.
  - It says where haptics exist: an iOS app, or an Android app that is not on a TV.
- `apps/web/src/layouts/Default.tsx`: installs the control taps instead of the tile taps.
- `apps/web/src/components/settings/DeviceControls.tsx` and `apps/web/src/pages/settings/appearance.tsx`: the new switch and the card's summary.
- No native change: the iOS `HapticPlugin` (`SceneDelegate.swift`) and the Android `VIBRATE` permission are already there.
- Apple TV (`apps/appletv`): nothing to change, since it has no vibration and no switch.
- Tests:
  - `apps/web/tests/haptics.test.ts` (unit)
  - a new e2e script `apps/web/tests/e2e/haptics.mjs`
  - check that `appletv-parity.mjs` still passes: the switch is hidden in TV mode.
