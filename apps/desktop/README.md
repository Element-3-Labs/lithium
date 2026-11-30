# desktop

The Lithium desktop app (macOS, Windows, Linux): [Tauri 2](https://tauri.app) around the web UI build (`apps/web`), with `lithium-server` bundled.

- **Same UI as the browser.** Connect, sign in, browse, play and run the server, with mouse and keyboard. The web UI runs in app mode: it asks for a server's address and talks to it with a device token.
- **"On this computer."** On the connect screen, this starts the bundled server, so this computer can be the household's server.
  - Data lives in the app's data folder (`…/computer.lithium.desktop/server`), and the log is `server.log` in the app's log folder.
  - The server listens on port 8730 when free and advertises itself on the network, so TVs at home find it.
  - The bundled server also serves the web UI to browsers at home (`--ui-dir` → the bundled `web/` folder).
  - A fresh server opens the setup wizard in the app; the server stops when the app quits.
- **Permissions.** The app window only reaches the app's own command (`start_server`), with no shell or filesystem access.

## Build

```sh
./scripts/desktop-sidecar.sh    # release lithium-server → src-tauri/binaries/lithium-server-<triple>
pnpm --filter desktop dev        # the app against the web dev server (set LITHIUM_SERVER_BIN to a server binary)
pnpm --filter desktop build      # web build + bundle (.app/.dmg, .msi, .deb/.AppImage)
```

`src-tauri` is its own Cargo workspace, so the server's builds and CI don't pull in Tauri.

Not yet: libmpv playback (change `add-desktop-mpv-player`), auto-update, code signing.
