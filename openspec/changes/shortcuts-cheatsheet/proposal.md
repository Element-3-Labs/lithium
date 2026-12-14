## Why
The app answers many keys and remote presses (holding Up opens the full player, holding OK opens a tile's menu, J/K/L/F/M/S/I/N in the player, ⌘P for Find, Backspace goes back…), but nothing tells people they exist.

## What Changes
- The profile menu (bottom left) gains **Keyboard shortcuts** on devices with a keyboard or a remote (TV mode, or any device that isn't touch-only).
- It opens a cheatsheet listing, by group, only the shortcuts active on this device: no Find palette or voice key on a TV, history keys only in the desktop app, ⌘ or Ctrl as the system uses, OK and Back on a TV.
- The list lives in one place (`lib/shortcuts.ts`); a unit test keeps its video player keys in step with the player's own key table.

## Impact
- Web: `lib/shortcuts.ts`, `components/ShortcutsDialog.tsx` (mounted once in the layout), `AppNav`'s profile menu.
- No server change. Apple TV unchanged (its remote has no such keys).
