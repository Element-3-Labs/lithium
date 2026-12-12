## Why

With a keyboard or a TV remote, a page should open on its natural starting point. Today title pages open on their heading (so Play is never focused), pressing Back can leave focus on the Back button, the first arrow on a page with nothing marked goes to Back, and settings and server pages ignore their own starting point because the layout's wraps it.

## What Changes

- Title pages no longer focus their heading for keyboard and TV users: movies and episodes open on Play (or Resume, or Stream from…), shows and seasons on the next episode's Play, albums on Play, artists on their first album; the "not here" page opens on its main button.
- Playlists open on Play instead of their first track.
- The innermost start mark wins, so a settings or server page's own starting point beats the layout's.
- The Back button never keeps or takes arrival focus: a page reached with focus on Back moves it to its starting point, and the first arrow on a page with nothing focused skips Back.
- `/server` (the list of servers you manage) opens on the first server.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `web-ui`: where a page starts for keys and remotes.

## Impact

- `apps/web/src/lib/focusFirstMedia.ts`, `apps/web/src/lib/spatialNav.ts`, `apps/web/src/components/BackButton.tsx`, `apps/web/src/components/NotHere.tsx`, `apps/web/src/pages/title/[ref].tsx`, `apps/web/src/pages/playlists/[server]/[id].tsx`, `apps/web/src/pages/server/index.tsx`.
- Tests: `apps/web/tests/focusFirstMedia.test.ts`, `apps/web/tests/spatialNav.test.ts`; e2e `apps/web/tests/e2e/keyboard-focus.mjs`.
