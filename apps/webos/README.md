# webos

The Lithium app for LG TVs (webOS 23 and later: 2023 models on): the web UI (`apps/web`) packaged as a webOS web app.

- **Contents.** `build.sh` takes the web UI's file build (`pnpm --filter web build:file`: one classic script with relative paths, because module scripts can't load from files). It adds `appinfo.json`, the icons and `shell.js`, and loads `shell.js` first.
- **`shell.js`.** Sets `window.lithiumShell = { platform: 'webos', tv: true }`, so the UI starts in TV mode, asks for the server's address and signs in with a device token. It also:
  - listens for the media keys;
  - maps Back (461) to the page visited before (never leaving from home), and a held Back (0.8 s) to quitting the app;
  - maps play/pause to the space bar;
  - fills `AbortSignal.timeout`.
- **Routes** live in the URL hash (the UI is loaded from files).

## Build

```sh
./build.sh      # → build/ ; packaged to an .ipk when the webOS CLI (`ares-package`) is installed
```

Packaging and installing need the webOS TV CLI (`ares-*`) and a TV in Developer Mode.

**Tested so far:** the `build/` folder opened from `file://` in desktop Chrome: connect, sign-in, artwork, live events and D-pad focus. **Not tested yet:** packaging, and running on an LG TV or the webOS emulator.
