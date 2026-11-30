# Tasks

## 1. Shared core

- [x] 1.1 Create `packages/core` (api client setup with optional token and `onUnauthorized`, `problemMessage`, `unwrap`, address, format, playback capabilities, wanted, invite, avatar, setup checklist), moving the existing logic tests. Verify: `pnpm --filter @lithium/core test` and typecheck.

## 2. Web app foundation

- [x] 2.1 Scaffold `apps/web` (Vite, React, TS strict, Tailwind v4 with the Nuxt UI's `main.css`, Vitest), file-based routes, layout, auth guard (pure, tested), session and libraries stores, events, connection modes (served/app), TV mode and spatial navigation, view transitions. Verify: `pnpm --filter web typecheck test build`.
- [x] 2.2 Port the shadcn-vue components used (alert-dialog, badge, button, dialog, dropdown-menu, input, label, progress, select, sheet, skeleton, sonner, switch, table, tabs) to shadcn/ui React. Verify: typecheck.

## 3. Pages and components

- [x] 3.1 Shell and entry: AppNav, SetupBanner, login, setup, join, profiles, connect (app mode). Verify: sign-in, setup and invite flows against a dev server.
- [x] 3.2 Browse and play: index, libraries, `libraries/[id]`, `items/[id]`, `people/[id]`, MediaPlayer, PosterTile, CastRow, FocusBackdrop, HeroThumb, ScoreChips, ReleaseList, SubtitleSearch, artwork theme. Verify: browse and play a film, resume, change audio and subtitles.
- [x] 3.3 Admin: users, settings (index, server, metadata, indexers, quality, downloads, subtitles, connections, devices), downloads, wanted (index and `[id]`), calendar, and their dialogs (Library, Access, Invite, User, WantedAdd, DownloadDestination, Organize, FolderPicker, TemplateField, ArtworkFields, LibraryFields, LibraryCard, LibraryStatus, AvatarPicker, UserAvatar). Verify: every page loads and saves against a dev server.
- [x] 3.4 Port the Playwright smoke test to `apps/web` and run it. Verify: the smoke test passes.

## 4. Switch-over

- [x] 4.1 Server and scripts serve and build `apps/web`. Desktop loads the web build (connect page offers "On this computer"), `open_server_ui` is removed, and the web build is bundled as the server UI. Delete `apps/server-ui`; update `AGENTS.md`, the READMEs and root scripts. Verify: `pnpm --filter desktop dev` connects, signs in and plays; `cargo test` (UI-hosting tests) passes.

## 5. Platform apps

- [x] 5.1 `apps/android` (Capacitor): TV launcher, back button, TV mode, `NativePlayer` (Media3 ExoPlayer) with capabilities and progress. Verify: `./gradlew assembleDebug` builds; install on the Android TV emulator if an image is available.
  - Done on the Android 16 phone emulator (no TV image installed): connect, token sign-in, artwork, native capabilities, direct play in ExoPlayer, progress saved, Back closes the player (`tests/e2e/android.mjs`).
- [x] 5.2 `apps/tizen` and `apps/webos` packaging with key handling. Verify: the packaging scripts produce their folders; the SDK packaging step is documented as not run here.
  - The Tizen `build/` folder passes the app-mode check from `file://` in Chrome (`tests/e2e/filemode.mjs`). webOS uses the same build and shell pattern.
- [x] 5.3 `apps/xbox` UWP + WebView2 host. Verify: the project files are complete; not built (needs Windows).
  - Written, not built.
- [x] 5.4 `apps/client` → `apps/appletv` on `packages/core`, web and desktop targets removed, labels aligned with the web TV mode. Verify: typecheck and tests.
  - Typecheck passes; no tvOS simulator runtime here, so not run.

## 6. Wrap-up

- [x] 6.1 Retarget the client tasks of `add-desktop-mpv-player` and `seekable-hls` to `apps/web`/`apps/appletv`. Run the full checks (`cargo fmt --check && cargo clippy -- -D warnings && cargo test`, `pnpm lint && pnpm typecheck && pnpm test`). Verify: all pass.
  Done 2026-11-30: both changes target `apps/web`/`apps/appletv`; Rust checks, `pnpm typecheck` and `pnpm test` pass. There is no `pnpm lint` script yet.
