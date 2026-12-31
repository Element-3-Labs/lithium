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

/** What an animation can be set to do, shown at the cover's bottom right while it plays. `react`: "React to the music", each in its own way (the covers pulse with the bass, the logo hits the walls on the beat). `glow`: the spectrum's line crackles like a current. `arm`: the record has its tonearm. */
export type AnimationOption = 'react' | 'glow' | 'arm'
/** What the full-screen player can show in the cover's square, the default first, each with its own `options`. One more: an entry here, and its drawing in each app's player. */
export const COVER_ANIMATIONS = [
  /** The covers; the caged logo for music without one. */
  { id: 'covers', label: 'Covers', options: ['react'] },
  /** The caged logo, always. Its id is from when it moved as a DVD player's: devices keep it. */
  { id: 'dvd', label: 'Caged logo', options: ['react'] },
  /** The queue as a list, the playing song large. */
  { id: 'queue', label: 'Queue', options: [] },
  /** The seekbar's line, going on to the screen's edge as the sound's spectrum. */
  { id: 'spectrum', label: 'Audio spectrum', options: ['glow'] },
  /** A car on an endless road behind the whole player, changing lane on the drums (drive.ts). It always follows the music. */
  { id: 'drive', label: 'Night drive', options: [] },
  /** The covers as ever, over a sea of dots which follows the music (waves.ts). The options are those of what's in the square. */
  { id: 'waves', label: 'Waves', options: ['react'] },
  /** The cover as the label of a record which fills the screen, turning, with a tonearm which follows the song (vinyl.ts). */
  { id: 'vinyl', label: 'Vinyl', options: ['arm'] },
] as const satisfies readonly { id: string; label: string; options: readonly AnimationOption[] }[]
export type CoverAnimation = (typeof COVER_ANIMATIONS)[number]['id']
/** The choice kept on a device; the default for none, or one this version doesn't know. */
export const coverAnimationOf = (kept: string | null | undefined): CoverAnimation => COVER_ANIMATIONS.find((a) => a.id === kept)?.id ?? 'covers'
/** Whether this animation has that option. */
export const animationHas = (id: CoverAnimation, option: AnimationOption): boolean => (COVER_ANIMATIONS.find((a) => a.id === id)!.options as readonly AnimationOption[]).includes(option)
