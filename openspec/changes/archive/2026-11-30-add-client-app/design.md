## Decisions

### Stack and structure

The app comes from Expo's `with-tv` example: Expo SDK 57 with `react-native-tvos@0.86-stable` and `@react-native-tvos/config-tv`, a combination Expo tests. It uses Expo Router (`src/app`). The web build uses `expo export --platform web`, which the Tauri shell will load.

```
src/app/_layout.tsx        session gate: connect → sign in → profile → (tabs)
src/app/connect.tsx        server address
src/app/sign-in.tsx
src/app/profiles.tsx
src/app/index.tsx          home
src/app/library/[id].tsx
src/app/item/[id].tsx
src/app/play/[file].tsx
src/lib/api.ts             openapi-fetch client bound to the saved server and token
src/lib/session.ts         saved server, token, user (secure store / localStorage)
src/lib/capabilities.ts    per platform
src/components/*           Focusable, Shelf, Poster, Button, PinPad
src/player/Player.tsx      react-native-video; Player.web.tsx: <video> + hls.js
```

### Focus

Every interactive element is a `Pressable` with `focusable` and a focus style: an amber outline, and a scale of 1.05 on posters. Shelves are horizontal `FlatList`s. TV's focus engine moves between them. On web, `Pressable` gets keyboard focus, and arrow keys move focus with a small spatial handler.

`shortcut:` the web handler only moves along rows and columns of the grid, not with true spatial geometry.

### Playback capabilities

- **tvOS (AVPlayer):** `mp4`, `mov`; `h264`, `hevc`; `aac`, `ac3`, `eac3`; HLS; HDR; 6 channels.
- **Android TV (ExoPlayer):** `mp4`, `mkv`, `webm`; `h264`, `hevc`, `vp9`, `av1`; `aac`, `ac3`, `eac3`, `opus`, `flac`; HLS.
- **Web:** probed in the browser, the same way the web UI does it.

### Sessions and auth

The token is sent as `Authorization: Bearer`. A `401` clears it and returns to sign-in. The server address is stored without a trailing slash, and `/api/v1/health` must answer before it's saved.

### CORS

`tower_http::cors::CorsLayer`:
- `allow_origin(Any)`;
- methods GET, POST, PUT, PATCH and DELETE;
- headers `authorization`, `content-type` and `range`;
- exposes `content-range`, `accept-ranges` and `content-length`;
- **no** `allow_credentials`.

Cookie-authenticated browser sessions therefore can't be used cross-site; only bearer tokens work, and an attacker's page doesn't have them.

### Verification

- **TypeScript and unit tests:** Vitest on the pure logic (capabilities, address parsing, progress rules).
- **Web export end to end:** Playwright against a running server: connect, sign in, home, detail, play.
- **Native builds:** compiling the Android TV build with Gradle, when the Android SDK is available, catches native config errors. tvOS needs a simulator runtime to run, so it's only compiled when possible.
