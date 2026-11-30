# Design

## Context

- **`apps/server-ui`:** Nuxt 4 SPA, about 6,200 lines: 23 pages, 26 components, 15 shadcn-vue components, composables. It already has browse and play (`MediaPlayer.vue`, hls.js), TV mode (`?tv=1`, `spatialNav.ts`) and view transitions. It authenticates with the same-origin session cookie (`createApiClient('', fetch)`).
- **`apps/client`:** Expo + react-native-tvos. Connect, sign-in with a bearer token, profiles, home, library, item and player screens. `AuthImage` fetches artwork with the token.
- **Server (`auth.rs::request_token`):** accepts `Authorization: Bearer` or the cookie. CORS allows any origin. The `/api/v1/events` websocket is unauthenticated (existing; out of scope).
- **Desktop (`apps/desktop`):** loads `apps/client`'s web build, starts the sidecar server (`start_server`) and opens the Nuxt UI in a second window (`open_server_ui`).

## Goals / Non-Goals

**Goals:**
- One React web UI with the same behaviour and look as the Nuxt UI.
- It runs both from the server and inside app shells.
- `packages/core` is shared with the Apple TV app.
- Thin platform shells.

**Non-Goals:** new product features, store publishing, Roku and PlayStation.

## Decisions

### 1. Stack for `apps/web`
- **Libraries:** Vite 8, React 19.2 (same version as the Apple TV app), TypeScript strict, Tailwind v4 (same `main.css` tokens), shadcn/ui React components (Radix), `lucide-react`, `sonner`, `hls.js`, `react-router` 8 in library mode, Vitest.
- **No TanStack Query:** pages fetch exactly as the Vue pages do (`unwrap(api.GET(...))` in effects), so behaviour and error messages stay identical.
- **Shared state:** the Vue `useState` stores (session, libraries) become small external stores read with `useSyncExternalStore` (`lib/store.ts`), with no state library.

### 2. File-based routes, like Nuxt
`src/pages/**/*.tsx` is loaded with `import.meta.glob`, and paths follow Nuxt's rules (`[id]` → `:id`, `index` → `/`). Adding a page never touches a shared router file, so pages can be ported in parallel.
- **Auth guard:** a component before the layout runs the global auth middleware as one pure function, `guard(path, session)` (unit-tested). It returns a redirect or nothing.
- **Transitions:** links and navigation use React Router's `viewTransition`, keeping the poster-to-detail transition.

### 3. Two connection modes, one build
- **Served mode:** the page is served by a Lithium server (`/api/v1/health` answers on the same origin). Base URL `''`, cookie authentication, plain image URLs.
- **App mode:** inside a shell, or when `/api/v1/health` doesn't answer on this origin.
  - **Connect:** the `/connect` page asks for an address, checks it (`packages/core` `normalizeAddress` + health check), and stores it.
  - **Requests:** they use `Authorization: Bearer <token>`, from the login response, stored in `localStorage`.
  - **Images:** they go through `useImageSrc(url)`, which fetches with the token and returns a blob URL.
  - **Events:** the websocket opens on the stored server's host.
- **TV mode:** a shell sets `window.lithiumShell = { platform, tv: true }` before the page loads, and TV mode turns on automatically. `?tv=1` keeps working in browsers.

### 4. `packages/core`
The pure TypeScript shared by web and Apple TV:
- `api.ts`: `createClient(base, token)`, `unwrap` and `problemMessage` (no router dependency; a `onUnauthorized` callback instead).
- `address.ts`: from the client.
- `format.ts`, `playback.ts` (capability probes and tables), `wanted.ts`, `invite.ts`, `avatar.ts`, `setup.ts` (setup checklist).

Each moves with its tests. Built as TypeScript sources consumed directly (workspace package, no build step), like `@lithium/api-client`.

### 5. Shells
- **Desktop (Tauri):**
  - `frontendDist` → `../../web/dist`; `devUrl` → the web dev server.
  - `start_server` stays. The web app's connect page offers "On this computer" when `window.__TAURI_INTERNALS__` is present.
  - `open_server_ui` and the second window are removed, since admin is in the app.
  - The `server-ui` resource is replaced by the web build, which the sidecar serves to browsers on the LAN.
- **Android (`apps/android`, Capacitor 8):**
  - One APK with `LEANBACK_LAUNCHER` and a TV banner, `android:banner`, touchscreen not required.
  - Web assets come from `apps/web/dist`.
  - A small Kotlin plugin, `NativePlayer`: `play({url, start, title, subtitles})` opens a Media3/ExoPlayer activity. It emits `progress` and `ended`, and `capabilities()` reports `MediaCodecList` and display HDR.
  - The web player uses it when `lithiumShell.platform === 'android'`.
  - Back: Capacitor's `backButton` → `history.back()`, or exit at home.
- **Tizen (`apps/tizen`):** `config.xml` (TV profile, `http://tizen.org/privilege/internet`, key registration for media keys) and `build.sh`, which copies `apps/web/dist` and runs `tizen package` when Tizen Studio is installed.
- **webOS (`apps/webos`):** `appinfo.json`, icons and `build.sh` (`ares-package`). Back is `keyCode 461`.
- **Xbox (`apps/xbox`):** a C# UWP project (Xbox family) with WebView2 loading the bundled web build from a virtual host (`SetVirtualHostNameToFolderMapping`). It maps gamepad B to Back.
- **Unverified here:** Tizen, webOS and Xbox can't be built on this Mac without their SDKs (Windows for Xbox). They are written to their documented formats and marked "not built" in their READMEs.

### 6. Apple TV (`apps/appletv`)
- `git mv apps/client apps/appletv`.
- Its `lib/api`, `address`, `capabilities` and format helpers are replaced by `packages/core`.
- `*.web.tsx` files, react-native-web and `@tauri-apps/api` are removed.
- Screens and labels are aligned with the web TV mode (same strings in both).
- Builds with `expo prebuild` and Xcode. The tvOS simulator runtime isn't installed here, so typecheck and tests are the gate.

### 7. Migration order and parity
- **Parity check:** `apps/web` is built next to `apps/server-ui` and compared page by page: same routes, labels and API calls. The existing Playwright smoke test (`apps/server-ui/tests/e2e/smoke.mjs`) is ported and must pass against `apps/web`.
- **Switch-over:** only then do the server default, the desktop and the scripts switch, and `apps/server-ui` is deleted.

## Risks / Trade-offs

- [Behaviour drift while porting about 6,200 lines] → port page by page from the Vue source, keep labels verbatim, port the logic tests, and run the smoke test.
- [App mode images: one fetch per poster] → the same cost as today's tvOS app; blob URLs are revoked on unmount.
- [Android web view performance on cheap sticks] → the web UI stays light (no heavy animation in TV mode); native playback avoids web video decoding.
- [Unverified shells (Tizen, webOS, Xbox)] → documented and isolated; they don't affect the other platforms.
- [In-flight changes] → `add-desktop-mpv-player` and `seekable-hls` client tasks are retargeted to `apps/web` and `apps/appletv` (noted in their task lists).

## Decisions made during implementation

### 8. Events WebSocket in app mode
`/api/v1/events` is authenticated like the API, but browsers can't set headers on a WebSocket. Apps therefore offer the subprotocols `lithium` and `bearer.<token>`:
- `auth.rs::request_token` reads the token from that entry, after `Authorization` and before the cookie.
- The endpoint answers `lithium`, never echoing the token.

The token never appears in a URL or a log line.

### 9. Builds for TV apps that load files
Tizen and webOS load the UI from `file://`, where module scripts can't load (null origin) and there are no server paths. `vite build --mode file` (`pnpm --filter web build:file`) builds a single classic script with relative paths, targeting Chromium 94 (Samsung and LG 2023+ models). The router uses the URL hash when the page runs from files or opens as `…/index.html` (Xbox's virtual host). Each shell's `shell.js` loads first. It sets `window.lithiumShell`, maps the remote's Back to Escape on the focused element (dialogs close first; Escape goes back one level), leaves the app from home, and fills `AbortSignal.timeout`.

### 10. Android playback hand-off
`MediaPlayer` keeps all session logic (decision, tracks, progress) and only swaps the output. When `nativePlayer` (Capacitor plugin) exists:
- capabilities come from `MediaCodecList` and the display;
- the session URL goes to ExoPlayer;
- `progress` events feed the same `report()`;
- closing ExoPlayer closes the web player.

`PlayerActivity` catches the Back key in `dispatchKeyEvent`, because remotes send it as a key.
