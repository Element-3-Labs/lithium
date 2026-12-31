/** What the full-screen player shows for music without a cover: the Lithium mark in its place, held in the square as in a cage: it drifts about the middle, and the drums throw it against the walls (beat.ts). */

/** Whether `poster` is a picture of the music's own: not missing, nor the title on a gradient the server draws instead (`v=d-`, `poster_url` in items.rs). */
// shortcut: a queue entry kept without its poster asks `v=0`, which may be a drawn one too; its details say so a moment later.
export const hasCover = (poster: string | null | undefined): poster is string => !!poster && !/\/images\/poster\?v=d-/.test(poster)

/** Where on its drift (seconds) the mark is at the start of a song (`title`): its own place, always the same. */
export function driftStart(title: string): number {
  let hash = 0
  for (let i = 0; i < title.length; i++) hash = (Math.imul(hash, 31) + title.charCodeAt(i)) >>> 0
  return (hash % 10000) / 10
}

/** How far from the middle it drifts, against the way to a wall. */
export const DRIFT = 0.3
/** Where the mark drifts to after `at` seconds, from the middle (0) towards a wall (-1, 1). Waves that never line up again: it looks like no path at all. */
export function driftAt(at: number): { x: number; y: number } {
  'worklet'
  return {
    x: DRIFT * (0.6 * Math.sin(0.83 * at) + 0.4 * Math.sin(1.91 * at + 1)),
    y: DRIFT * (0.6 * Math.sin(1.07 * at + 2) + 0.4 * Math.sin(1.63 * at)),
  }
}

/** The Lithium mark's shape (px): the apps' own picture of it, cut to its edges. */
export const LITHIUM_MARK = { width: 436, height: 480 }

/**
 * How much of the square a logo of this shape takes, across and down (0 to 1): the same area whatever
 * its shape, so that a wide one weighs as much as Lithium's, and never so long that it hardly moves.
 */
export function markSize({ width, height }: { width: number; height: number }): { across: number; down: number } {
  const ratio = width / height
  const across = Math.sqrt(0.0862 * ratio)
  const shrink = Math.min(1, 0.55 / across, 0.55 / (across / ratio))
  return { across: across * shrink, down: (across / ratio) * shrink }
}

const channels = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)) as [number, number, number]
/** `from`, `part` of the way to `to` (0 to 1), as `#rrggbb`. */
function mix(from: string, to: string, part: number): string {
  const end = channels(to)
  return `#${channels(from).map((value, i) => Math.round(value + (end[i]! - value) * part).toString(16).padStart(2, '0')).join('')}`
}

/**
 * The smoke's colours: its ground, the smoke itself, and the light in it and from each side touched.
 * Lithium's for its own logo, else from the logo's palette; the light never so bright that white text over it is hard to read.
 */
export function smokeColors(palette?: { background: string; accent: string } | null): { ground: string; smoke: string; light: string } {
  if (!palette) return { ground: '#0c0d10', smoke: '#383b4a', light: '#f0960f' }
  const { background, accent } = palette
  const [r, g, b] = channels(accent)
  const bright = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
  return { ground: mix(background, '#000000', 0.35), smoke: mix(background, accent, 0.18), light: mix(accent, '#000000', Math.max(0, 1 - 0.62 / bright)) }
}
