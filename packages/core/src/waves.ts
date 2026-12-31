/**
 * The full player's "Waves": a sea of dots behind the whole player. The bass raises a ridge in front,
 * which rolls away to the horizon, and we fly over it: slowly over calm music, fast over quick music. Drawn by each app; how it moves and its colours are here.
 */
import { albumHue, hslHex } from './albumColor'

/** The bass of the last moments, newest first, one each `TRAIL_STEP` seconds: the ridges on their way to the horizon. */
export const TRAIL = 48
export const TRAIL_STEP = 0.06
/** How many of the spectrum's bands are the bass (up to about 120 Hz). */
const BASS = 6
/** The first band of the treble (about 1.4 kHz). */
const TREBLE = 20

/** How far the flight goes before the sea is the same again: every wave of it, and every turn, fits in (their frequencies are hundredths). */
export const FLIGHT = 200 * Math.PI
/** How fast it goes (a second), over the calmest music and the quickest. */
export const SLOWEST_FLIGHT = 0.5
export const FASTEST_FLIGHT = 3.4
/** How much the bands rise each second, all their rises added up: about 0.02 in a held chord, 0.08 in a slow piano, 0.2 in a ballad, 0.35 to 0.5 in quick drums. */
const CALM = 0.05
const QUICK = 0.45

/** The bands a snare bursts in, all at once (about 700 Hz to 6 kHz). */
const SNARE = [16, 27] as const

/** One of the drums: the sound where it plays, slowly, and its hardest stroke lately. */
type Drum = { held: number; hardest: number }
/** How hard `drum` is struck now (0 to 1): what stands out of the sound around it (over `slow` seconds), against its hardest lately, so that it's alike in any song. Under `faint` it's never a full stroke. */
function struck(drum: Drum, sound: number, slow: number, faint: number, step: number): number {
  drum.held += (sound - drum.held) * (1 - Math.exp(-step / slow))
  const now = Math.max(0, sound - drum.held)
  drum.hardest = Math.max(faint, now, drum.hardest * Math.exp(-step / 5))
  return now / drum.hardest
}

export interface Waves {
  trail: Float32Array
  /** The same for the snare: the waves of light. */
  light: Float32Array
  /** How far it is to the next place in the trail (0 to 1): the ridges glide, they don't jump. */
  part: number
  /** Seconds the sea has flowed. */
  time: number
  /** How fast it flows: 1 playing, 0 at rest. */
  flow: number
  /** How strong the sound is, slowly (0 to 1): the light follows it, and never flashes with the drums. */
  level: number
  /** The voices and instruments, and the treble (0 to 1): the swell's height, and the ripples and glints on it. */
  middle: number
  treble: number
  /** How much the sound rises each second, over the last ones; and how quick that makes the music (0 to 1). */
  busy: number
  pace: number
  kick: Drum
  snare: Drum
  /** How far it has flown, up to `FLIGHT`. */
  flown: number
  /** The spectrum a frame ago. */
  before: readonly number[]
}
export const newWaves = (): Waves => ({ trail: new Float32Array(TRAIL), light: new Float32Array(TRAIL), part: 0, time: 0, flow: 0, level: 0, middle: 0, treble: 0, busy: 0, pace: 0, kick: { held: 0, hardest: 0 }, snare: { held: 0, hardest: 0 }, flown: 0, before: [] })

/** One frame, `dt` seconds after the last: `heights` are the spectrum's (`stepSpectrum`). Changes `waves`. */
export function stepWaves(waves: Waves, heights: readonly number[], dt: number, playing: boolean): void {
  const step = Math.min(Math.max(dt, 0), 0.1)
  const mean = (list: readonly number[]) => list.reduce((sum, height) => sum + height, 0) / list.length
  waves.flow += ((playing ? 1 : 0) - waves.flow) * (1 - Math.exp(-step / 0.6))
  waves.level += (mean(heights) - waves.level) * (1 - Math.exp(-step / 0.8))
  if (step) waves.busy += (mean(heights.map((height, band) => Math.max(0, height - (waves.before[band] ?? height)))) / step - waves.busy) * (1 - Math.exp(-step / 2.5))
  waves.before = heights
  waves.pace = Math.min(1, Math.max(0, (waves.busy - CALM) / (QUICK - CALM)))
  waves.middle += (mean(heights.slice(BASS, TREBLE)) - waves.middle) * (1 - Math.exp(-step / 0.25))
  waves.treble += (mean(heights.slice(TREBLE)) - waves.treble) * (1 - Math.exp(-step / 0.12))
  waves.time += step * waves.flow * (0.6 + 0.8 * waves.pace)
  waves.flown = (waves.flown + step * waves.flow * (SLOWEST_FLIGHT + (FASTEST_FLIGHT - SLOWEST_FLIGHT) * waves.pace)) % FLIGHT
  waves.part += step / TRAIL_STEP
  while (waves.part >= 1) {
    waves.part -= 1
    waves.trail.copyWithin(1, 0)
    waves.light.copyWithin(1, 0)
  }
  // The bass drum: a ridge. A held bass makes nearly none.
  const bass = mean(heights.slice(0, BASS))
  waves.trail[0] = 0.88 * struck(waves.kick, bass, 0.9, 0.15, step) ** 1.3 + 0.12 * bass
  // The snare: a wave of light. Hi-hats alone are too faint for one.
  waves.light[0] = struck(waves.snare, mean(heights.slice(...SNARE)), 0.5, 0.14, step) ** 1.6
}

/** Whether nothing moves any more: no need for another frame until the song plays. */
export const wavesRest = (waves: Waves): boolean => waves.flow < 0.01 && waves.level < 0.004 && [waves.trail, waves.light].every((trail) => trail.every((height) => height < 0.004))

/**
 * Where the plane is after `flown`, and how it's held: it wanders left and right, leans into each turn, and its nose
 * goes up and down with it. `x`, `y`: aside and up. `turned`: its way, against straight ahead. `lean`: the horizon's, to the right's top. `nose`: up.
 */
export function flightAt(flown: number): { x: number; y: number; turned: number; lean: number; nose: number } {
  const [wide, tight, high, low] = [0.05 * flown, 0.13 * flown, 0.09 * flown + 2, 0.21 * flown]
  return {
    x: 4 * Math.sin(wide) + Math.sin(tight),
    y: 1.55 + 0.33 * Math.sin(high) + 0.1 * Math.sin(low),
    turned: 0.2 * Math.cos(wide) + 0.13 * Math.cos(tight),
    lean: -6.5 * (0.01 * Math.sin(wide) + 0.0169 * Math.sin(tight)),
    nose: 1.6 * (0.0297 * Math.cos(high) + 0.021 * Math.cos(low)),
  }
}

/** `near`: the dots in front. `crest`: halfway, the brightest. `far`: at the horizon. `sky`: the glow over it. */
export type WaveColors = { near: string; crest: string; far: string; sky: string }
/** The album's own colour in front, its complementary one at the horizon; Lithium's orange, and blue, without any. */
export function waveColors(palette?: { background: string; accent: string } | null): WaveColors {
  const hue = albumHue(palette)
  return { near: hslHex(hue, 0.85, 0.42), crest: hslHex(hue, 0.85, 0.62), far: hslHex(hue + 0.5, 0.75, 0.62), sky: hslHex(hue + 0.5, 0.6, 0.16) }
}
