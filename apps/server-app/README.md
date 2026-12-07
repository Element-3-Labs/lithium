# Lithium Server

The Lithium Server app (Tauri 2): runs `lithium-server` on this computer from the menu bar or the
tray, with its settings, its log, start at login, crash restarts and automatic updates. The spec is
`openspec/changes/server-app/` (then `openspec/specs/server-app/`).

- `src-tauri/src/`: `main.rs` (window, tray actions, commands), `server.rs` (start, health,
  graceful stop through the server's manager endpoint, crash watch), `settings.rs` (settings and
  the flags they make), `updater.rs` (the update feed `server-app.json`, installed when idle),
  `tray.rs`.
- The window is a second page of the web app: `apps/web/server-app.html` and
  `apps/web/src/server-app/`. In a plain browser (`pnpm --filter web dev`, then
  `/server-app.html`) it runs on stand-ins for the app's commands (`preview.ts`).

## Develop

```sh
sh scripts/desktop-sidecar.sh server-app   # the server and FFmpeg, beside the app
pnpm dev:server-app
```

The first launch uses the real defaults: port 8730, the standalone server's data folder, a login
item. To try it without them, write `settings.json` in the app's data folder first
(`~/Library/Application Support/computer.lithium.server/` on macOS), e.g.
`{"dataDir": "/tmp/lithium-try", "port": 18820, "startAtLogin": false}`.
`LITHIUM_UPDATE_FEED` points it at a test update feed.
