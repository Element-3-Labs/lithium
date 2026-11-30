# desktop

The Lithium desktop app (macOS, Windows, Linux): [Tauri 2](https://tauri.app) around the client's web build (`apps/client`), with `lithium-server` bundled.

- **Same app as the TVs.** Connect, sign in, browse and play, with mouse and keyboard. Playback uses `<video>` with hls.js, and the server converts what the computer can't play.
- **"On this computer."** On the connect screen, this starts the bundled server, so this computer can be the household's server.
  - Data lives in the app's data folder (`…/computer.lithium.desktop/server`), and the log is `server.log` in the app's log folder.
  - The server listens on port 8730 when free and advertises itself on the network, so TVs at home find it.
  - On first start, the setup wizard opens in a window, then you sign in in the app.
  - The server stops when the app quits.
- **"Server settings"** opens the server's web UI in its own window. That window has no access to the app.
- **Permissions.** The app window only reaches the app's two commands (`start_server`, `open_server_ui`), with no shell or filesystem access.

## Build

```sh
./scripts/desktop-sidecar.sh    # release lithium-server → src-tauri/binaries/lithium-server-<triple>
pnpm --filter desktop dev        # the app against the client's dev server (set LITHIUM_SERVER_BIN to a server binary)
pnpm --filter desktop build      # client web build + web UI + bundle (.app/.dmg, .msi, .deb/.AppImage)
```

`src-tauri` is its own Cargo workspace, so the server's builds and CI don't pull in Tauri.

Not yet: libmpv playback, auto-update, code signing, signing in to the web UI window automatically.
