## Why

The Downloads page acts on one download at a time. Pausing, resuming, re-checking or clearing out several downloads means repeating the same menu once per row. Library pages already let people pick several titles and act on them together.

## What Changes

- A **Select** button on the Downloads page, next to the list's filters, starts selecting. Each row then shows a check box at its start; a click on the row or its box ticks it, Shift ticks a range, and ⌘/Ctrl-click on a row starts selecting directly. Escape or **Done** ends it.
- The selection bar used under library lists shows under the list: "N selected", **Select all** (the downloads shown), **Clear**, and only the actions that fit at least one picked download:
  - **Pause** (those running, seeding or waiting),
  - **Resume** (those paused or done, unless their files left the downloads folder),
  - **Check files again** (those that still have their files and aren't looking for peers),
  - **Remove from list** (files stay) and **Delete with files**, both confirmed first; deleting says how many and how much space.
- Each action runs on the downloads it applies to, a few at a time, then says how it went ("Paused 4 downloads", or "3 of 4 paused" with why the others failed), ends selecting and reloads the list.
- The selection hook and the bar's frame become reusable for rows other than library items.
- No server change: the existing per-download endpoints are used.
- A row's own Pause or Resume that fails now says why (it failed silently), and the list reloads after any action, even a failed Pause all.
- Escape while selecting ends selecting without also going back a page (library pages too).

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `downloads`: download control gains acting on several downloads at once from the Downloads page.

## Impact

- `apps/web/src/lib/selection.ts` (generic `useSelection`), `apps/web/src/components/SelectionBar.tsx` (`SelectionFrame`), `apps/web/src/pages/server/[key]/downloads.tsx`.
- e2e `apps/web/tests/e2e/grab.mjs`, `coverage.ts`; website catalog and downloads page.
- Every app that runs the web UI (desktop, phones, Android TV, Tizen, webOS, Xbox) gets it; the Apple TV app has no Downloads page.
