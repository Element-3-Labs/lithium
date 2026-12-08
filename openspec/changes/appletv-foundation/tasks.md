## 1. Shared code

- [x] 1.1 `@lithium/tokens`: colours, type, radii, spacing, sizes, motion, TV scale
- [x] 1.2 `mixOklab` with tests (#1f2023 / #27282a / #2b2c2f over #141518)
- [x] 1.3 Web test: `styles.css` equals the tokens
- [x] 1.4 `arrange` / `moved` moved to `@lithium/core` with their tests; the web imports them

## 2. Apple TV dependencies

- [x] 2.1 expo-image, expo-linear-gradient, react-native-svg, lucide-react-native, react-native-reanimated, expo-font, expo-audio, built for tvOS

## 3. Shell

- [x] 3.1 `theme.ts` from the tokens; the artwork theme context
- [x] 3.2 Sidebar: wordmark, Explore row, arranged list, user menu (no admin)
- [x] 3.3 Main column (1600 cap, padding), Back, placeholder routes
- [x] 3.4 Menu goes back, exits only from Home

## 4. Effects

- [x] 4.1 FocusBackdrop with glow and grain
- [x] 4.2 PosterTile and Row (bleed, dimming), skeletons
- [x] 4.3 Page cross-fade, navigation tick (with the Appearance page's "Navigation sound" switch), reduced motion

## 5. Checks

- [x] 5.1 `pnpm typecheck && pnpm test`, appletv typecheck
- [x] 5.2 tvOS simulator build; `appletv.mjs` passes
- [x] 5.3 `appletv-parity.mjs`: home, a library, a title side by side; differences fixed or listed below

## Remaining differences

Read from `parity-home.png`, `parity-library.png` and `parity-title.png` (web left, Apple TV right). The shell (sidebar, main column, Back, row and tile sizes, focus ring, backdrop and glow) matches to a point or two. What differs:

- **The sidebar has no microphone button.** The web shows "Speak a command" where the browser can listen (`canListen()`, the Web Speech API); tvOS has no such API for apps, and its own dictation lives in the keyboard.
- **Home shows Continue watching and a row per library only.** The stats line, Home settings, the setup checklist, Recently added and the other rows come with `appletv-browse` (phase 2).
- **A library page has no toolbar or letter column,** so its grid gets one more column than the web's. Both come with `appletv-browse`.
- **The title page shows the cover, facts, tagline, overview, Play / Resume / From the start / Mark watched only.** Scores, Monitored, Favorite, Later, ⋯ and Cast & crew come with `appletv-titles` (phase 3).
- **The other pure libs (`titles`, `home`, `playerTime`, `stream`, `progress`, `overview`, `queue`, `homeSections`) are not moved into `@lithium/core` yet.** Each moves with the phase that first uses it on Apple TV, so nothing moves before it has a second user; `sidebar` moved here, as the shell needs it.
- **Placeholder pages** (Search, Discover, Calendar, Requests, Playlists, Settings, Your other apps, the feedback form) say "Not on Apple TV yet"; Appearance has only the "Navigation sound" row. Their phases build them.
- **Focus is drawn on the TV, not on the web screenshots:** the web is driven with the mouse there, the TV with the remote.
