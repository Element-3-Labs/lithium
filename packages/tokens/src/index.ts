/** DESIGN.md's tokens. Sizes are CSS px at 1×; TV apps multiply them by `tvScale` (web: `html.tv { font-size: 150% }`). */
export * from './oklab'

export const tvScale = 1.5
/** 1rem in px. */
export const rem = 16

export const colors = {
  /** The page ground, `--art-bg`'s fallback. */
  ground: '#101114',
  accent: '#e5a00d',
  accentForeground: '#1a1300',
  foreground: '#ececec',
  muted: '#a3a7b0',
  info: '#5aa9ff',
  warning: '#f0b23e',
  danger: '#ff6b5e',
  onDanger: '#1a0503',
  success: '#46c37b',
  scrim: '#000000',
} as const

/** The steps derived from the ground: `color-mix(in oklab, ground <ground>%, white <white>%)`. */
export const surfaceMix = {
  surface: { ground: 88, white: 6 },
  raised: { ground: 82, white: 10 },
  border: { ground: 80, white: 12 },
} as const

/** From `--radius` (0.5rem): sm, md, lg, xl as Tailwind's theme computes them. */
export const radius = { sm: 6, md: 8, lg: 12, xl: 16, full: 9999 } as const

/** The 4 px spacing scale (Tailwind steps). */
export const space = { 0.5: 2, 1: 4, 1.5: 6, 2: 8, 2.5: 10, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48, 14: 56 } as const

type Type = { size: number; lineHeight: number; weight: '400' | '500' | '600'; tracking?: number }
/** Size and line height in px; tracking in em. */
export const type = {
  display: { size: 48, lineHeight: 48, weight: '600', tracking: -0.025 },
  headline: { size: 30, lineHeight: 36, weight: '600', tracking: -0.025 },
  /** Tailwind text-2xl: row and section headings. */
  title: { size: 24, lineHeight: 32, weight: '600', tracking: -0.025 },
  titleSm: { size: 18, lineHeight: 28, weight: '600' },
  bodyLg: { size: 18, lineHeight: 29.25, weight: '400' },
  body: { size: 16, lineHeight: 24, weight: '400' },
  nav: { size: 15.2, lineHeight: 22.8, weight: '400' },
  bodySm: { size: 14, lineHeight: 20, weight: '400' },
  label: { size: 12, lineHeight: 16, weight: '500' },
  /** The "Lithium" wordmark: Space Grotesk 500, text-xl, tight. */
  logo: { size: 20, lineHeight: 28, weight: '500', tracking: -0.025 },
} as const satisfies Record<string, Type>

export const fonts = { logo: 'Space Grotesk' } as const

export const sizes = {
  /** The sidebar, 14.5rem. */
  sidebar: 232,
  /** The main column's cap. */
  contentMax: 1600,
  /** Main column padding from `lg`: px-14 py-12. */
  mainPadX: 56,
  mainPadY: 48,
  /** A row's tile, w-40. */
  rowTile: 160,
  /** Grids: minmax(9.5rem, 1fr). */
  gridTile: 152,
  button: 40,
  buttonSm: 36,
  buttonLg: 48,
  icon: 20,
  logo: 32,
  focusRing: 3,
  focusOffset: 3,
  resumeBar: 4,
} as const

export const shadows = {
  /** Poster lift: 0 8px 24px -12px rgb(0 0 0 / 0.6). */
  poster: { y: 8, blur: 24, spread: -12, opacity: 0.6 },
  hero: { y: 24, blur: 48, spread: -16, opacity: 0.7 },
} as const

/** Durations in ms. */
export const motion = {
  /** Hover, tile lift, chrome fades, the ground easing to a new colour. */
  base: 200,
  /** The Apple TV app's page cross-fade (the web UI's pages change at once). */
  page: 220,
  /** The backdrop cross-fade. */
  backdrop: 250,
  /** The full player from one song to the next: the covers' short slide and fade… */
  cover: 300,
  /** …while the blurred cover behind slides and fades (and the colours ease, on the web) a little longer. */
  artwork: 500,
  sheetIn: 320,
  sheetOut: 220,
  /** A focused tile is featured after this settle… */
  featureIn: 120,
  /** …and cleared this long after focus leaves. */
  featureOut: 400,
} as const

export const effects = {
  /** The focused tile's scale. */
  focusScale: 1.05,
  backdropOpacity: 0.3,
  /** The default backdrop's amber glow and grain. */
  glowOpacity: 0.045,
  grainOpacity: 0.04,
  /** A row's tile less visible than this is dimmed to `dimmed`. */
  visible: 0.98,
  dimmed: 0.35,
} as const

/** The navigation tick (lib/navSound.ts). */
export const navTick = { from: 1400, to: 900, ms: 50, gain: 0.06, minGap: 30 } as const
