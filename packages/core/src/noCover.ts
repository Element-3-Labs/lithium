/** What the full-screen player shows for music without a cover: the Lithium mark bouncing in its place, as the logo of an idle DVD player did. */

/** Whether `poster` is a picture of the music's own: not missing, nor the title on a gradient the server draws instead (`v=d-`, `poster_url` in items.rs). */
// shortcut: a queue entry kept without its poster asks `v=0`, which may be a drawn one too; its details say so a moment later.
export const hasCover = (poster: string | null | undefined): poster is string => !!poster && !/\/images\/poster\?v=d-/.test(poster)

/**
 * Seconds the mark takes across (`x`) and down (`y`). 17 and 13 times 0.32 s: it meets a corner exactly
 * once every `corner` seconds (17 × 13 × 0.32), a few times a song.
 */
export const BOUNCE = { x: 5.44, y: 4.16, corner: 70.72 } as const

/** Where in its path (seconds, over two corners) the mark is at the start of a song (`title`): its own place, always the same, and never about to meet a corner. */
export function bounceStart(title: string): number {
  let hash = 0
  for (let i = 0; i < title.length; i++) hash = (Math.imul(hash, 31) + title.charCodeAt(i)) >>> 0
  const at = 5 + (hash % 600) / 10
  return hash & 1024 ? at + BOUNCE.corner : at
}

/** How far across (or down) it is after `at` seconds, from 0 to 1 and back, crossing in `each`. */
export function bounceAt(at: number, each: number): number {
  'worklet'
  const turn = (at / each) % 2
  return turn > 1 ? 2 - turn : turn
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

/** What an animation can be set to do, shown at the cover's bottom right while it plays. `react`: "React to the music", each in its own way (the covers pulse with the bass, the logo bounces on the beat). `glow`: the spectrum's line crackles like a current. */
export type AnimationOption = 'react' | 'glow'
/** What the full-screen player can show in the cover's square, the default first, each with its own `options`. One more: an entry here, and its drawing in each app's player. */
export const COVER_ANIMATIONS = [
  /** The covers; the bouncing logo for music without one. */
  { id: 'covers', label: 'Covers', options: ['react'] },
  /** The bouncing logo, always. */
  { id: 'dvd', label: 'DVD-like logo', options: ['react'] },
  /** The queue as a list, the playing song large. */
  { id: 'queue', label: 'Queue', options: [] },
  /** The seekbar's line, going on to the screen's edge as the sound's spectrum. */
  { id: 'spectrum', label: 'Audio spectrum', options: ['glow'] },
] as const satisfies readonly { id: string; label: string; options: readonly AnimationOption[] }[]
export type CoverAnimation = (typeof COVER_ANIMATIONS)[number]['id']
/** The choice kept on a device; the default for none, or one this version doesn't know. */
export const coverAnimationOf = (kept: string | null | undefined): CoverAnimation => COVER_ANIMATIONS.find((a) => a.id === kept)?.id ?? 'covers'
/** Whether this animation has that option. */
export const animationHas = (id: CoverAnimation, option: AnimationOption): boolean => (COVER_ANIMATIONS.find((a) => a.id === id)!.options as readonly AnimationOption[]).includes(option)
