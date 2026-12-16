## Why
Settings and server settings stack up to three rows of pills. With a keyboard or a remote, a person goes
across, down, across again, and the rows wrap. One vertical list is walked with Up and Down alone.

Implements the product principle "TV-usable" for settings.

## What Changes
- Settings and server settings show their pages in one list on the left, in named groups
  that open and close: closed at first but for the page shown's, then as the device left them.
- Personal settings, a flat list until now, get groups: You, App, Connections.
- Keys: Up and Down walk the list, OK opens a page and keeps focus in the list, Right enters the page,
  Left comes back to the row of the page shown, then goes to the sidebar.
- The Apple TV app's settings get the same list.

## Capabilities

### New Capabilities
- `settings-navigation`: the list of settings pages, and how keys move through it.

### Modified Capabilities
- none in `openspec/specs/`.

## Non-goals
- Phones keep their list of sections and their three server pages.
- Page addresses don't change.

## Impact
- `packages/core/src/settings.ts`, `apps/web` (`SideNav`, `ServerLayout`, `SettingsLayout`, `spatialNav`,
  grids that follow their column), `apps/appletv` (`settings/Settings.tsx`), `DESIGN.md`.
- E2e: `settings-nav.mjs` (new) and the scripts that used the pills.
