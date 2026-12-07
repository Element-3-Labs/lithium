## Why
Space did nothing for playback once focus sat on a button, a tab or a tile (after clicking one, it stays focused): it pressed that control again instead. Space should play or pause from anywhere outside a form field.

## What Changes
- Space plays or pauses what plays (here, cast, or the app being controlled) wherever focus is, except in form fields: text fields, selects, switches, checkboxes, radios, sliders, listbox options and menu items.
- Buttons, tabs, links and tiles no longer keep Space, in the page and in the full-screen player. Enter still presses them.
- Item menus no longer open with Space held: Enter held, a finger, a remote's OK, the ContextMenu key and Shift+F10 still open them.

## Capabilities
### Modified Capabilities
- `web-ui`: Space plays or pauses outside form fields; item menus drop Space held.

## Impact
`apps/web/src/lib/playerKeys.ts`, `lib/longPress.ts`, `components/MediaPlayer.tsx`, their tests.
