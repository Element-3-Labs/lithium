import { colors as tokens, flatten, mixOklab, radius as radii, sizes, space as steps, surfaceMix, tvScale, type as typeScale } from '@lithium/tokens'
import { Platform, type TextStyle } from 'react-native'

/**
 * The web UI's TV mode is its desktop layout at 150% (`html.tv { font-size: 150% }`): every rem
 * size × 1.5 here. CSS px sizes (focus ring, the 1600 px cap) stay as they are.
 */
export const scale = Platform.isTV ? tvScale : 1
/** A web size in rem-based px (Tailwind's 4 = 16 px) as points. */
export const px = (n: number) => n * scale

/** The surfaces derived from a ground, as `color-mix` gives them on the web (with its transparency). */
export function surfacesOf(ground: string) {
  const mix = (m: { ground: number; white: number }) => mixOklab(ground, m.ground, '#ffffff', m.white)
  return { surface: mix(surfaceMix.surface), surfaceRaised: mix(surfaceMix.raised), border: mix(surfaceMix.border) }
}

const defaults = surfacesOf(tokens.ground)

/** The default theme. Artwork changes ground, accent and the surfaces: read them from `useTheme()` (lib/artwork). */
export const colors = {
  background: tokens.ground,
  ...defaults,
  /** The raised step drawn opaque on the default ground, for places with nothing behind them. */
  surfaceRaisedFlat: flatten(defaults.surfaceRaised, tokens.ground),
  foreground: tokens.foreground,
  muted: tokens.muted,
  accent: tokens.accent,
  accentForeground: tokens.accentForeground,
  info: tokens.info,
  warning: tokens.warning,
  danger: tokens.danger,
  success: tokens.success,
  /** Tailwind's bg-foreground/5, /10 and /15 (the Explore row, skeletons, focused menu items). */
  foreground5: 'rgba(236,236,236,0.05)',
  foreground10: 'rgba(236,236,236,0.1)',
  foreground15: 'rgba(236,236,236,0.15)',
}

/** Tailwind steps as points: space[4] is 16 px × 1.5. */
export const space = Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, px(v)])) as { [K in keyof typeof steps]: number }

/** `--radius` is 0.5rem (it scales); the other radii add CSS px to it (which don't). */
const base = px(radii.md)
export const radius = { sm: base + radii.sm - radii.md, md: base, lg: base + radii.lg - radii.md, xl: base + radii.xl - radii.md, full: 9999 }

const text = (t: { size: number; lineHeight: number; weight: TextStyle['fontWeight']; tracking?: number }): TextStyle => ({
  fontSize: px(t.size),
  lineHeight: px(t.lineHeight),
  fontWeight: t.weight,
  letterSpacing: t.tracking ? t.tracking * px(t.size) : undefined,
  fontVariant: ['tabular-nums'],
})
/** DESIGN.md's type scale (`type.body.fontSize` …), with tabular numerals as on the web's body. */
export const type = Object.fromEntries(Object.entries(typeScale).map(([k, v]) => [k, text(v)])) as { [K in keyof typeof typeScale]: TextStyle }
/** The wordmark's font, bundled by expo-font's config plugin (app.json). */
export const logoFont = 'SpaceGrotesk-Medium'

export const layout = {
  sidebar: px(sizes.sidebar),
  /** px, not rem: the cap doesn't grow in TV mode. */
  contentMax: sizes.contentMax,
  mainPadX: px(sizes.mainPadX),
  mainPadY: px(sizes.mainPadY),
  rowTile: px(sizes.rowTile),
  gridTile: px(sizes.gridTile),
  ring: sizes.focusRing,
  ringOffset: sizes.focusOffset,
}

/** Tailwind's `color/30`: a `#rrggbb` or `#rrggbbaa` colour at `a` of its opacity. */
export function withAlpha(color: string, a: number) {
  const base = color.length === 9 ? parseInt(color.slice(7), 16) / 255 : 1
  return color.slice(0, 7) + Math.round(base * a * 255).toString(16).padStart(2, '0')
}
