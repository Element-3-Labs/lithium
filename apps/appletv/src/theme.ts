import { Platform } from 'react-native'

/** Sizes grow on TVs, seen from the couch (10-foot UI). */
export const scale = Platform.isTV ? 1.5 : 1
const s = (n: number) => Math.round(n * scale)

/** DESIGN.md: dark charcoal, amber accent, artwork first. */
export const colors = {
  background: '#141518',
  surface: '#1e2024',
  surfaceRaised: '#2a2c31',
  foreground: '#ececec',
  muted: '#a3a7b0',
  accent: '#e5a00d',
  accentForeground: '#1a1300',
  danger: '#ff6b5e',
  success: '#46c37b',
}

export const space = { xs: s(4), sm: s(8), md: s(16), lg: s(24), xl: s(40), gutter: s(Platform.isTV ? 60 : 32) }
export const radius = { sm: s(6), md: s(10), lg: s(14) }
export const type = { caption: s(13), body: s(16), title: s(20), heading: s(28), display: s(40) }
/** Poster width in shelves and grids. */
export const posterWidth = s(Platform.isTV ? 170 : 150)
