# client

The Lithium app for TVs and desktops: Expo with `react-native-tvos` for Apple TV and Android TV, and its react-native-web build for desktops, run inside Tauri (`apps/desktop`). See [PRD §8](../../docs/PRD.md#8-client-app-requirements).

## What it does

- **Connect.** Asks for the server address (`192.168.1.20` → `http://192.168.1.20:8730`), checks `/api/v1/health`, and remembers it.
- **Sign in.** Then the profile picker, with a PIN pad. The token is kept in the secure store on TV and in local storage on web.
- **Browse.**
  - Home: Continue watching, then a shelf per library.
  - Library: a poster grid.
  - Detail: play or resume, seasons and episodes, watched toggle.
- **Player.** Server playback sessions with this device's capabilities, so files are converted only when needed.
  - TV uses `react-native-video` (AVPlayer, ExoPlayer); web uses `<video>` with hls.js.
  - It resumes, saves progress every 10 s, and offers audio and subtitle choice.
- **Input.** D-pad on TV. On web, arrow keys move focus to the nearest item, Escape goes back, and the mouse works.

The API is called with a bearer token and without cookies. Server images are fetched with the token too: as image headers on TV, and as blob URLs on web, so the token never ends up in a URL.

## Develop

```sh
pnpm dev:client                     # web, in a browser
pnpm --filter client build:web      # static web build in apps/client/dist
pnpm --filter client prebuild:tv    # native TV projects (android/, ios/) for Android TV and tvOS
pnpm --filter client android        # build and run on an Android TV emulator or device
pnpm --filter client typecheck && pnpm --filter client test
```

Native builds need Xcode (tvOS) or the Android SDK with a JDK 17+ (Android Studio's bundled JDK works: `JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"`).

`tests/e2e.mjs` drives the web build against a running server; see the comment at its top.

Not yet: remote access over iroh (the app reaches servers on the network or at a reachable address), music, search, phones.
