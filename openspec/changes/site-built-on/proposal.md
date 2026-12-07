## Why

Lithium stands on open-source projects (FFmpeg, librqbit, iroh, SQLite, Tauri and more), but the website names them only in passing. They should be credited where Lithium uses them, and all in one place.

## What Changes

- One list of the projects Lithium is built on (`apps/site/src/data/builtOn.ts`): name, link, license, what it does in Lithium.
- The Credits page opens with all of them, grouped (server, media, networking, apps), with their licenses.
- The home page shows the main ones, linking to the Credits page.
- Each feature page, media page and documentation page can name the projects behind it (`builtOn` in its front matter), shown as a "Built on" panel.
- The documentation names the project where it does the work (librqbit for downloads, FFmpeg and hls.js for playback, iroh for remote access, the SMB library for shares, Tauri for the desktop apps).
- The footer links "Open source" to the list.

## Capabilities

### New Capabilities
- `website-credits`: the website credits the open-source projects Lithium is built on.

### Modified Capabilities

## Impact

`apps/site`: content schemas, feature, media, docs and credits pages, the home page, the footer, docs and feature content, tests.
