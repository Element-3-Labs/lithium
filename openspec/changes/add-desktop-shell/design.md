## Decisions

### Process

The Rust command `start_server` locates the sidecar:
- next to the app's executable (bundled);
- else `LITHIUM_SERVER_BIN` (development).

It picks the port (8730 if a bind succeeds, else `127.0.0.1:0`'s port), then spawns:

```
lithium-server --data-dir <app data>/server --port <port> --ui-dir <resources>/server-ui
```

stdout and stderr go to `<app log>/server.log`. It polls `http://127.0.0.1:<port>/api/v1/health` for up to 20 s, then returns the address.

The child is kept in managed state:
- a second call returns the running address, or restarts the server if it exited;
- `RunEvent::Exit` kills it.

`std::process::Command` is used, not the shell plugin, so no shell permissions are granted to the web view.

### Web view permissions

Only the app's own commands are allowed (`start_server`, `open_server_ui`), through a capability file. No filesystem or shell plugins are installed.

### The client side

The client detects Tauri with `'__TAURI_INTERNALS__' in window`. The web-only module `desktop.web.ts` lazy-imports `@tauri-apps/api/core` `invoke`; the native module is a no-op stub.

After starting the server, the connect screen calls `GET /api/v1/setup`:
- if setup is needed, it opens the web UI window and shows "Finish setting up in the window, then sign in here";
- otherwise it goes to sign-in.

### Workspace

`apps/desktop/src-tauri` has its own `[workspace]`, and the root workspace excludes it. Tauri pulls in WebKit and GTK on Linux, which server CI doesn't need.
