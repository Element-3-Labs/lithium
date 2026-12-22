## Why
With the keyboard or a remote, the sidebar is a long list: libraries, then playlists, then the profile menu. Reaching the playlists or the profile means pressing Down many times, and holding Down leaves for the music bar.

## What Changes
- In the sidebar, holding Down jumps to the first playlist (Favorites) from above the playlists, and to the profile menu from the playlists or below.
- Holding Down still jumps to the music bar everywhere else, but no longer from the sidebar.
- The keyboard shortcuts list and the Apple TV's remote buttons help say so.

## Capabilities
### Modified Capabilities
- `tv-apps`: holding Down in the sidebar jumps a section (web and Apple TV); the music bar is not reached from the sidebar.

## Impact
- Web: `lib/spatialNav.ts` (`sidebarJump`), markers in `AppNav.tsx` and `PlaylistNav.tsx`, `lib/shortcuts.ts`; e2e `now-playing.mjs`.
- Apple TV: `lib/sidebarFocus.ts`, `Focusable.tsx`, `Sidebar.tsx`, `MusicPlayer.tsx`, `lib/control.ts`, `RemoteButtonsDialog.tsx`.
- Website: the navigation feature page.
