# xbox

The Lithium app for Xbox: a small UWP app (Xbox device family) that shows the web UI (`apps/web`) in WebView2.

- **Loads the bundled UI.** `build.ps1` puts the web UI's file build (`pnpm --filter web build:file`) in `Lithium/web`. The app serves it from the virtual host `https://lithium.app/` and navigates nowhere else.
- **TV mode from the start.** `shell.js` runs before the page and sets `window.lithiumShell = { platform: 'xbox', tv: true }`. The web UI then asks for the server's address and signs in with a device token, like every app.
- **Controller.** Pointer mode is off. The D-pad moves focus as arrow keys do, A activates, Menu acts as play/pause, and B (or the system Back) goes back to the page visited before, never out of home. Holding B (0.8 s) quits the app.

## Build (Windows only)

Requirements: Visual Studio 2022 with the *Universal Windows Platform development* workload, and an Xbox in Developer Mode to sideload.

```powershell
./build.ps1          # web file build → Lithium/web, then the sideload package (Release, x64)
```

**Not built yet.** This project was written on macOS, without Windows or an Xbox, from the documented UWP and WebView2 formats. The first build on Windows is its first test.
