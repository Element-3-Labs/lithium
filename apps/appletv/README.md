# appletv

The Lithium app for Apple TV: Expo with `react-native-tvos`. tvOS has no web view, so this is the one app that doesn't wrap the web UI (`apps/web`). It mirrors the web UI's TV mode instead: the same screens, labels and navigation, with the shared logic of [`@lithium/core`](../../packages/core) (API access, server addresses, formatting, the AVPlayer capability table). See [PRD §8](../../docs/PRD.md#8-client-app-requirements).

## What it does

- **Connect.** Asks for the server address (`192.168.1.20` → `http://192.168.1.20:8730`), checks `/api/v1/health`, and remembers it.
- **Sign in.** Then the profile picker, with a PIN pad. The token is kept in the device's secure store.
- **Browse.** Home (Continue watching, then a shelf per library), a library's poster grid, details with play/resume, seasons and episodes, and watched state.
- **Player.** Server playback sessions with AVPlayer's capabilities, so files are converted only when needed. It resumes, saves progress every 10 s, and offers audio and subtitle choice.
- **Input.** The Siri Remote, through tvOS's native focus engine.

The API is called with a bearer token. Server images are fetched with the token as image headers, so the token never ends up in a URL.

## Develop

```sh
pnpm --filter appletv prebuild     # native tvOS project (ios/)
pnpm --filter appletv tvos         # build and run on an Apple TV simulator or device
pnpm --filter appletv typecheck && pnpm --filter appletv test
```

Native builds need Xcode with the tvOS platform installed (Xcode → Settings → Components).

When a label or screen changes in the web UI's TV mode, change it here too.
