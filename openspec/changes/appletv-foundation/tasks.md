## 1. Shared code

- [ ] 1.1 `@lithium/tokens`: colours, type, radii, spacing, sizes, motion, TV scale
- [ ] 1.2 `mixOklab` with tests (#1f2023 / #27282a / #2b2c2f over #141518)
- [ ] 1.3 Web test: `styles.css` equals the tokens
- [ ] 1.4 `arrange` / `moved` moved to `@lithium/core` with their tests; the web imports them

## 2. Apple TV dependencies

- [ ] 2.1 expo-image, expo-linear-gradient, react-native-svg, lucide-react-native, react-native-reanimated, expo-font, expo-audio, built for tvOS

## 3. Shell

- [ ] 3.1 `theme.ts` from the tokens; the artwork theme context
- [ ] 3.2 Sidebar: wordmark, Explore row, arranged list, user menu (no admin)
- [ ] 3.3 Main column (1600 cap, padding), Back, placeholder routes
- [ ] 3.4 Menu goes back, exits only from Home

## 4. Effects

- [ ] 4.1 FocusBackdrop with glow and grain
- [ ] 4.2 PosterTile and Row (bleed, dimming), skeletons
- [ ] 4.3 Page cross-fade, navigation tick, reduced motion

## 5. Checks

- [ ] 5.1 `pnpm typecheck && pnpm test`, appletv typecheck
- [ ] 5.2 tvOS simulator build; `appletv.mjs` passes
- [ ] 5.3 `appletv-parity.mjs`: home, a library, a title side by side; differences fixed or listed below

## Remaining differences
