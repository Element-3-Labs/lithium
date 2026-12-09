## Why

The About page shows which Lithium version you run, but not whether a newer one exists. Only the desktop app can check for updates today, and only from Settings → Devices. People on the web page, a TV or a phone have no way to know that they're behind.

## What Changes

- The About page gets a **Check for updates** button, on every platform.
- **Desktop app:** the button runs the updater's check. That's the same check as Settings → Devices: an update it finds is offered in a note, with Install and restart.
- **Everywhere else:** the page asks GitHub for the newest published Lithium release and compares it with the version it runs. It says one of three things:
  - "Lithium is up to date";
  - "Lithium X is available", with a link to what's new in X and where the update comes from (the page served by a server updates with the server; an app updates from where it was installed);
  - why the check failed.
- Drafts, pre-releases and FFmpeg's releases never count as a newer Lithium.

## Capabilities

### New Capabilities
- `about-page`: the About page, and its update check.

### Modified Capabilities
None.

## Impact

- Web UI: `pages/about.tsx`, and a new `lib/latestRelease.ts` with unit tests.
- The browser calls `api.github.com` only when the person presses the button. There's no automatic check outside the desktop app.
- e2e: `about.mjs` covers the check, with GitHub stubbed.
