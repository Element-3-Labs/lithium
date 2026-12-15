# tizen

The Lithium app for Samsung TVs (Tizen 7.0 and later: 2023 models on): the web UI (`apps/web`) packaged as a Tizen web app.

- **Contents.** `build.sh` takes the web UI's file build (`pnpm --filter web build:file`: one classic script with relative paths, because module scripts can't load from files). It adds `config.xml`, the icon and `shell.js`, and loads `shell.js` first.
- **`shell.js`.** Sets `window.lithiumShell = { platform: 'tizen', tv: true }`, so the UI starts in TV mode, asks for the server's address and signs in with a device token. It also:
  - registers the media keys;
  - maps Back (10009) to the page visited before (never leaving from home), and a held Back (0.8 s) to quitting the app;
  - maps play/pause to the space bar;
  - fills `AbortSignal.timeout`.
- **Routes** live in the URL hash (the UI is loaded from files).

## Build

```sh
./build.sh      # → build/ ; packaged to a .wgt when Tizen Studio's CLI (`tizen`) is installed
```

Packaging and installing need Tizen Studio with the TV extension and a Samsung certificate profile (`TIZEN_PROFILE`, default `lithium`).

**Tested so far:** the `build/` folder opened from `file://` in desktop Chrome: connect, sign-in, artwork, live events and D-pad focus. **Not tested yet:** packaging, and running on a Samsung TV or the Tizen emulator.
