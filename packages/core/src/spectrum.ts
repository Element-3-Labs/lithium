/**
 * The full player's "Audio spectrum": the seekbar's line goes on past its left end and bends with the
 * music there. From the sound's bands to the line's points, shared by the web UI and the Apple TV app
 * (each step a worklet), so it looks the same everywhere.
 */

/** The bands heard, evenly spaced to the ear between these two frequencies (Hz). The iPhone's and Apple TV's audio taps (`BassTap`) use the same. */
export const SPECTRUM_BANDS = 32
export const SPECTRUM_FROM = 40
export const SPECTRUM_TO = 12_000
/** Below this it's silence (a quiet master's hiss shouldn't move the line). */
const FLOOR = 0.0005
/** How far under the loudest a band still shows (dB). */
const RANGE = 36
/** Music has less and less energy going up: what a band gains for each doubling of its frequency (dB), so that the treble moves too. */
const TILT = 3

/** The middle frequency of band `band`. */
export const bandFrequency = (band: number) => SPECTRUM_FROM * (SPECTRUM_TO / SPECTRUM_FROM) ** ((band + 0.5) / SPECTRUM_BANDS)

/** The loudest of each band in a Fourier transform's `bins` (dB, from 0 Hz to half of `rate`), as amplitudes. */
export function spectrumBands(bins: Float32Array, rate: number): number[] {
  const each = rate / 2 / bins.length
  const ratio = SPECTRUM_TO / SPECTRUM_FROM
  return Array.from({ length: SPECTRUM_BANDS }, (_, band) => {
    // A low band may be narrower than a bin: the nearest one.
    const first = Math.round((SPECTRUM_FROM * ratio ** (band / SPECTRUM_BANDS)) / each)
    const last = Math.max(first + 1, Math.round((SPECTRUM_FROM * ratio ** ((band + 1) / SPECTRUM_BANDS)) / each))
    let most = -Infinity
    for (let bin = first; bin < last && bin < bins.length; bin++) most = Math.max(most, bins[bin]!)
    return 10 ** (most / 20)
  })
}

export interface Spectrum {
  /** Each band's height, 0 to 1. */
  heights: number[]
  /** The loudest lately: quiet and loud songs move alike. */
  peak: number
  /** Seconds it has moved. */
  time: number
}
export const newSpectrum = (): Spectrum => ({ heights: new Array<number>(SPECTRUM_BANDS).fill(0), peak: FLOOR, time: 0 })

/**
 * One frame: `levels` are the bands' amplitudes now, at any scale (null: this song can't be heard, a
 * calm slow wave instead), `dt` the seconds since the last one. They rise fast and fall slowly; paused, they ease flat.
 */
export function stepSpectrum(was: Spectrum, levels: readonly number[] | null, dt: number, playing: boolean): Spectrum {
  'worklet'
  const step = Math.min(Math.max(dt, 0), 0.1)
  const time = was.time + step
  let peak = Math.max(FLOOR, was.peak * Math.exp(-step / 4))
  const tilted = levels?.map((level, band) => (Number.isFinite(level) ? level : 0) * 10 ** ((TILT * Math.log2(SPECTRUM_TO / SPECTRUM_FROM) * (band / SPECTRUM_BANDS)) / 20))
  if (tilted && playing) for (const level of tilted) peak = Math.max(peak, level)
  const heights = was.heights.map((height, band) => {
    let to = 0
    if (playing && tilted) {
      const level = tilted[band] ?? 0
      to = level <= FLOOR ? 0 : Math.max(0, 1 + (20 * Math.log10(level / peak)) / RANGE) ** 1.6
    } else if (playing) to = 0.2 + 0.1 * Math.sin(band * 0.55 - time * 0.9) + 0.07 * Math.sin(band * 0.23 + time * 0.6)
    const pace = !playing ? 0.12 : !tilted ? 0.4 : to > height ? 0.035 : 0.22
    return height + (to - height) * (1 - Math.exp(-step / pace))
  })
  return { heights, peak, time }
}

/** Whether nothing moves any more: no need for another frame until the song plays. */
export function spectrumRests({ heights }: Spectrum): boolean {
  'worklet'
  return heights.every((height) => height < 0.002)
}

/** The height at `u` along the line (0: the bass's end, 1: where it meets the seekbar), flat there. */
export function spectrumAt(heights: readonly number[], u: number): number {
  'worklet'
  const at = Math.min(Math.max(u, 0), 1) * (heights.length - 1)
  const band = Math.min(Math.floor(at), heights.length - 2)
  // A curve through the bands (Catmull-Rom), round at each: no kinks.
  const [a, b] = [heights[band]!, heights[band + 1]!]
  const [before, after] = [heights[band - 1] ?? a, heights[band + 2] ?? b]
  const t = at - band
  const height = Math.min(1, Math.max(0, a + 0.5 * t * (b - before + t * (2 * before - 5 * a + 4 * b - after + t * (3 * (a - b) + after - before)))))
  const left = Math.min(1, (1 - Math.min(Math.max(u, 0), 1)) / 0.18)
  return height * left * left * (3 - 2 * left)
}

/** Smooth noise, -1 to 1, that differs with `seed`. */
function noise(x: number, seed: number): number {
  'worklet'
  const cell = Math.floor(x)
  const of = (n: number) => {
    const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453
    return (s - Math.floor(s)) * 2 - 1
  }
  const f = x - cell
  return of(cell) + (of(cell + 1) - of(cell)) * f * f * (3 - 2 * f)
}

/** "Glow": how far the current pushes the line off its way (-1 to 1) at `along` pixels of it, `time` seconds in. Each strand of it has its `seed`. */
export function tremble(along: number, time: number, seed: number): number {
  'worklet'
  // Three waves, shorter and quicker each, going opposite ways: it crackles in place, it doesn't flow by.
  return 0.45 * noise(along / 52 + time * 1.6, seed) + 0.33 * noise(along / 19 - time * 4.3, seed + 7) + 0.22 * noise(along / 8 + time * 9.1, seed + 13)
}

/** The line's way, in pixels: along `y` to the seekbar's left end (`join`), then to its handle (`handle`). */
export interface LineWay {
  y: number
  /** Where it starts: the screen's left edge, or on an upright phone its right one. */
  start: number
  join: number
  handle: number
  /** How high the loudest band reaches. */
  high: number
  /** An upright phone: it crosses the screen at `top` first, then comes down at `left` and turns into the seekbar, with corners this round. */
  over?: { top: number; left: number; round: number }
}

/** How far apart the points are, and how far the current pushes them (px). */
const APART = 3
const PUSH = 11
/** What is left of the current along an upright phone's edge, beside the title. */
const TIGHT = 0.35

/**
 * The line's points (x, y, x, y…) from its start to the handle; `current` adds the tremble of "Glow".
 * Only the part before the seekbar moves with the music. The current fades out at the handle, which stays steady, and at the bar's left end when nothing comes before it.
 */
export function linePoints(way: LineWay, { heights, time }: Pick<Spectrum, 'heights' | 'time'>, current: { seed: number; push?: number } | null): number[] {
  'worklet'
  const { y, start, join, handle, high, over } = way
  const points: number[] = []
  // The functions in here aren't worklets of their own: one would keep the `along` it was made with.
  let along = 0
  // `up`: how far the line rises off its way there, along the normal (nx, ny); `loose`: how much of the current it has.
  const add = (x: number, at: number, nx: number, ny: number, up: number, loose: number) => {
    const off = up + (current ? tremble(along, time, current.seed) * PUSH * (current.push ?? 1) * loose : 0)
    points.push(x + nx * off, at + ny * off)
  }
  const length = Math.abs(join - start)
  if (over) {
    const { top, left, round } = over
    const across = start - left - round
    const down = y - top - 2 * round
    for (let d = 0; d < across; d += APART, along += APART) add(start - d, top, 0, -1, spectrumAt(heights, d / across) * high, 1 - (1 - TIGHT) * Math.max(0, 1 - (across - d) / 40))
    const turn = (cy: number, from: number) => {
      for (let d = 0; d < (round * Math.PI) / 2; d += APART, along += APART) {
        const angle = from + d / round
        add(left + round - Math.sin(angle) * round, cy - Math.cos(angle) * round, -Math.sin(angle), -Math.cos(angle), 0, TIGHT)
      }
    }
    turn(top + round, 0)
    for (let d = 0; d < down; d += APART, along += APART) add(left, top + round + d, -1, 0, 0, TIGHT)
    turn(y - round, Math.PI / 2)
    // Still off the outer side, now the lower one: no jump out of the corner.
    for (let x = left + round; x < handle; x += APART, along += APART) add(x, y, 0, 1, 0, Math.min(1, TIGHT + (x - left - round) / 40, (handle - x) / 24))
  } else {
    for (let x = start; x < handle; x += APART, along += APART) add(x, y, 0, -1, x < join ? spectrumAt(heights, (x - start) / length) * high : 0, Math.min(1, (handle - x) / 24, length ? 1 : (x - start) / 24))
  }
  points.push(handle, y)
  return points
}
