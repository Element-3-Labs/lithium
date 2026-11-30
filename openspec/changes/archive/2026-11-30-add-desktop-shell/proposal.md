## Why

PRD G10 and §8.3: on a computer, Lithium should be one install. The desktop app plays media, and can run the server itself ("On this computer"), so a household can start without a separate server machine. M2 calls for a Tauri 2 shell around the app's web build, with `lithium-server` embedded as a sidecar.

## What Changes

- **`apps/desktop`:** a Tauri 2 app.
  - It loads `apps/client`'s web build.
  - It bundles `lithium-server` (Tauri `externalBin`) and the web UI build (resources).
- **"On this computer."** On the client's connect screen, desktop only, this starts the embedded server through a Tauri command. The server:
  - keeps its data in the app's data folder;
  - listens on port 8730 when free, else a free port, on all interfaces, so TVs at home can use it;
  - advertises itself on the LAN.

  The app then connects to it. When the server still needs its owner account, the app opens the server's web UI in a window for the setup wizard, then comes back to sign in.
- **Lifecycle.**
  - The server stops when the app quits.
  - If it exits on its own, the next "On this computer" starts it again.
  - Its log goes to the app's log folder.
- **"Server settings"** in the app, when connected to the server on this computer, opens the web UI in an app window.
- **`scripts/desktop-sidecar.sh`** builds `lithium-server` in release mode and places it where Tauri expects it (`binaries/lithium-server-<target triple>`).

Non-goals:
- libmpv playback (PRD R3 fallback: the web build's `<video>` + hls.js, with server-side conversion);
- a token handoff into the web UI window (it asks to sign in);
- auto-update;
- signing and notarisation;
- Windows and Linux CI builds (the code is portable; CI covers macOS later).

## Capabilities

### New Capabilities
- `desktop-app`: desktop shell, embedded server, server UI window.

### Modified Capabilities
None.

## Impact

- New `apps/desktop` (its own Cargo workspace, excluded from the server's, so server CI stays lean).
- Client: the "On this computer" choice and "Server settings" on web when running in Tauri (lazy `@tauri-apps/api`).
- Root scripts `dev:desktop` and `build:desktop`.
