import type { Beat } from './beat'
import { EDGES, SCALES, WEIGHTS } from './drumsNet'

/**
 * The drums of a song, for "React to the music" on the caged logo: every bass drum, and the snares
 * that aren't in a quick run. Read from the song's sound on the device, once a song; the server has no
 * part in it. A bass guitar plays as low as a bass drum, and as suddenly: a very small network (8,000
 * numbers) tells them apart from how the sound spreads and dies away, then a hit that comes back at the
 * same place in the bars around counts for more. The Apple TV hears natively (`SongReader.swift`, the same
 * network) and shares the rest.
 */

/** The sound heard: one channel at this rate. */
export const DRUMS_RATE = 8000
/** A frame every 10 ms, each over the 64 ms around it. */
const HOP = 80
const SIZE = 512
const FRAME = 0.01
/** The network: three layers, each looking 5 frames, 1, 2 then 4 apart; then a bass drum and a snare. */
export const DRUMS_LAYERS = [
  { from: EDGES.length - 1, to: 24, wide: 5, apart: 1 },
  { from: 24, to: 24, wide: 5, apart: 2 },
  { from: 24, to: 16, wide: 5, apart: 4 },
  { from: 16, to: 2, wide: 1, apart: 1 },
]

/** The network's numbers: each layer's weights (to, from, wide), then its biases. */
export function drumsWeights(): Float32Array {
  const bytes = atob(WEIGHTS)
  const numbers = new Float32Array(bytes.length)
  let at = 0
  DRUMS_LAYERS.forEach(({ from, to, wide }, layer) => {
    const [weight, bias] = SCALES[layer] as [number, number]
    for (const [count, scale] of [[from * to * wide, weight], [to, bias]] as const) for (let i = 0; i < count; i++, at++) numbers[at] = ((bytes.charCodeAt(at) << 24) >> 24) * scale
  })
  return numbers
}
/** The bands' edges, in FFT bins. */
export const DRUMS_EDGES: number[] = EDGES

/** What's heard of each frame: how much it sounds like a bass drum, like a snare (0 to 1 each); then how loud it is, whole, under 110 Hz, over 170 Hz and over 940 Hz. */
const HEARD = 6
/** The first FFT bins of the last three, and where the first of them ends. */
const [DEEP, UPPER, SHARP] = [8, 11, 60]
/** `HEARD` numbers a frame, one frame after the other. `pause` is awaited now and then, for the page to draw. */
export async function hearDrums(samples: Float32Array, pause: () => Promise<unknown>): Promise<Float32Array> {
  const frames = Math.floor(samples.length / HOP) + 1
  let bands = EDGES.length - 1
  let sound = new Float32Array(frames * bands)
  const fft = spectrum()
  const loud = new Float32Array(frames * 4)
  let all = 0
  for (let f = 0; f < frames; f++) {
    const power = fft(samples, f * HOP - SIZE / 2)
    for (let b = 0; b < bands; b++) {
      let sum = 0
      for (let bin = EDGES[b]!; bin < EDGES[b + 1]!; bin++) sum += power[bin]!
      loud[f * 4]! += sum
      if (EDGES[b]! < DEEP) loud[f * 4 + 1]! += sum
      if (EDGES[b]! >= UPPER) loud[f * 4 + 2]! += sum
      if (EDGES[b]! >= SHARP) loud[f * 4 + 3]! += sum
      all += sound[f * bands + b] = sum / (EDGES[b + 1]! - EDGES[b]!)
    }
    if (f % 500 === 499) await pause()
  }
  // Against the song's own loudness.
  const mean = all / sound.length + 1e-9
  for (let i = 0; i < sound.length; i++) sound[i] = Math.log10(sound[i]! / mean + 1e-4)
  const numbers = drumsWeights()
  let at = 0
  for (const { from, to, wide, apart } of DRUMS_LAYERS) {
    const next = new Float32Array(frames * to)
    const biases = at + from * to * wide
    // In the order they're used, for speed: what one sound gives one place, side by side.
    const rows = new Float32Array(from * to * wide)
    for (let o = 0; o < to; o++) for (let i = 0; i < from; i++) for (let k = 0; k < wide; k++) rows[(o * wide + k) * from + i] = numbers[at + (o * from + i) * wide + k]!
    for (let f = 0; f < frames; f++) {
      for (let o = 0; o < to; o++) {
        let sum = numbers[biases + o]!
        for (let k = 0; k < wide; k++) {
          const place = f + (k - (wide >> 1)) * apart
          if (place < 0 || place >= frames) continue
          const [w, s] = [(o * wide + k) * from, place * from]
          for (let i = 0; i < from; i++) sum += rows[w + i]! * sound[s + i]!
        }
        next[f * to + o] = to === 2 ? 1 / (1 + Math.exp(-sum)) : Math.max(0, sum)
      }
      if (f % 1000 === 999) await pause()
    }
    at = biases + to
    sound = next
    bands = to
  }
  const heard = new Float32Array(frames * HEARD)
  for (let f = 0; f < frames; f++) {
    heard.set(sound.subarray(f * 2, f * 2 + 2), f * HEARD)
    for (let k = 0; k < 4; k++) heard[f * HEARD + 2 + k] = Math.sqrt(loud[f * 4 + k]!)
  }
  return heard
}

/** The power of each FFT bin of the `SIZE` samples from `start`, silence past the ends (radix 2, in place). */
function spectrum() {
  const [re, im, power] = [new Float64Array(SIZE), new Float64Array(SIZE), new Float64Array(SIZE / 2 + 1)]
  const bits = Math.log2(SIZE)
  const order = Array.from({ length: SIZE }, (_, i) => { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); return r })
  const hann = Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE))
  const cos = Array.from({ length: SIZE / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE))
  const sin = Array.from({ length: SIZE / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / SIZE))
  return (samples: Float32Array, start: number) => {
    for (let i = 0; i < SIZE; i++) {
      re[order[i]!] = (samples[start + i] ?? 0) * hann[i]!
      im[i] = 0
    }
    for (let half = 1; half < SIZE; half *= 2) {
      const turn = SIZE / (2 * half)
      for (let base = 0; base < SIZE; base += 2 * half) {
        for (let k = 0; k < half; k++) {
          const [a, b] = [base + k, base + k + half]
          const x = re[b]! * cos[k * turn]! - im[b]! * sin[k * turn]!
          const y = re[b]! * sin[k * turn]! + im[b]! * cos[k * turn]!
          re[b] = re[a]! - x
          im[b] = im[a]! - y
          re[a]! += x
          im[a]! += y
        }
      }
    }
    for (let i = 0; i <= SIZE / 2; i++) power[i] = re[i]! ** 2 + im[i]! ** 2
    return power
  }
}

/** Repeats looked for in 12 s at a time, moving on by 4; bars (or half ones) of 0.8 to 5.2 s. */
const [WINDOW, STEP, SHORTEST, LONGEST] = [1200, 400, 80, 520]
/** How sure of a bass drum, and of a snare. */
const [KICK, SNARE] = [0.3, 0.35]
/** Two of the same drum closer than this are one (frames). */
const ONE = 7
/** A snare this close (s) to another drum is part of a quick run: left out. */
const QUICK = 0.28

/** The whole song's drums, how hard each hits, which are snares and how strong the song is there, from what `hearDrums` heard. */
export async function pickDrums(heard: Float32Array, pause: () => Promise<unknown>): Promise<Beat> {
  const frames = heard.length / HEARD
  const lines = [0, 1].map((drum) => Float32Array.from({ length: frames }, (_, f) => heard[HEARD * f + drum]!))
  // Two frames early or late is still the same place in a bar.
  const wide = lines.map((line) => line.map((_, f) => Math.max(line[f - 2] ?? 0, line[f - 1] ?? 0, line[f]!, line[f + 1] ?? 0, line[f + 2] ?? 0)))
  const sure = lines.map((line) => line.slice())
  const level = lines.map((line) => {
    const mean = line.reduce((sum, x) => sum + x, 0) / (frames || 1)
    return line.map((x) => x - mean)
  })
  for (let start = 0; start < frames; start += STEP) {
    const end = Math.min(frames, Math.max(0, start - (WINDOW - STEP) / 2) + WINDOW)
    const first = Math.max(0, end - WINDOW)
    const reach = Math.min(LONGEST, end - first - 150)
    if (reach <= SHORTEST) continue
    // How alike the drums are one lag later, for each lag.
    const alike = (lag: number) => {
      let sum = 0
      for (const line of level) for (let f = first; f + lag < end; f++) sum += line[f]! * line[f + lag]!
      return sum / (end - first - lag)
    }
    const whole = alike(0) + 1e-9
    const table: number[] = []
    for (let lag = SHORTEST - 1; lag <= reach; lag++) table.push(alike(lag) / whole)
    const most = Math.max(...table.slice(1))
    const found = table.findIndex((x, i) => i > 0 && i < table.length - 1 && x >= table[i - 1]! && x > table[i + 1]! && x >= 0.9 * most)
    await pause()
    if (found < 0 || most < 0.15) continue
    const bar = found + SHORTEST - 1
    const trust = 3 * Math.min(1, most / 0.5)
    lines.forEach((line, d) => {
      for (let f = start; f < Math.min(frames, start + STEP); f++) {
        if (line[f]! <= 0.08) continue
        let [sum, count] = [0, 0]
        for (const bars of [-3, -2, -1, 1, 2, 3]) {
          const there = wide[d]![f + bars * bar]
          if (there !== undefined) [sum, count] = [sum + there, count + 1]
        }
        const odds = Math.log((line[f]! + 0.02) / (1.02 - line[f]!)) + trust * (sum / (count || 1) - 0.35)
        sure[d]![f] = 1 / (1 + Math.exp(-odds))
      }
    })
  }
  const tops = (line: Float32Array, least: number) => {
    const found: number[] = []
    for (let f = 0; f < frames; f++) {
      const here = line[f]!
      if (here <= least || (line[f - 1] ?? 0) > here || (line[f + 1] ?? 0) >= here) continue
      const last = found.at(-1)
      if (last === undefined || f - last >= ONE) found.push(f)
      else if (here > line[last]!) found[found.length - 1] = f
    }
    return found
  }
  const kicks = tops(sure[0]!, KICK)
  // The two at once are one hit.
  const snares = tops(sure[1]!, SNARE).filter((f) => !kicks.some((kick) => Math.abs(kick - f) <= ONE))
  const all = [...kicks, ...snares].sort((a, b) => a - b)
  const sharp = snaresOf(all, heard)
  const slow = (f: number) => all.every((other) => other === f || Math.abs(other - f) * FRAME > QUICK)
  const kept = all.map((f) => !snares.includes(f) || slow(f))
  const hits = all.filter((_, i) => kept[i])
  const sharpHits = sharp.filter((_, i) => kept[i])
  return { bar: Infinity, kicks: hits.map((f) => f * FRAME), powers: powersOf(hits, sharpHits, (f, snare) => heard[HEARD * f + (snare ? 4 : 2)] ?? 0), snares: sharpHits, energies: energiesOf(hits, heard) }
}

/** How long the song is listened to from a drum on, for how strong it is there (frames): about a bar. From the drum on, so that the first one of a chorus has all its light. */
const PART = 200
/** What separates its quiet parts from its main one, at least and at most (dB): an even song is strong all along, and one near silence doesn't make all the rest alike. */
const [EVEN, WIDE] = [6, 12]
/** How strong the song is at each of the `hits` (frames), from 0 in its quiet parts to 1 in its main one: how loud it is, against itself. */
function energiesOf(hits: number[], heard: Float32Array): number[] {
  const frames = heard.length / HEARD
  // The power up to each frame.
  const sums = new Float64Array(frames + 1)
  for (let f = 0; f < frames; f++) sums[f + 1] = sums[f]! + heard[HEARD * f + 2]! ** 2
  const loudness = (f: number) => {
    const end = Math.min(frames, f + PART)
    return 10 * Math.log10((sums[end]! - sums[f]!) / (end - f) + 1e-12)
  }
  const all = Array.from({ length: Math.ceil(frames / 50) }, (_, i) => loudness(i * 50)).sort((a, b) => a - b)
  const [quiet, main] = [all[Math.floor(all.length * 0.1)] ?? 0, all[Math.floor(all.length * 0.9)] ?? 0]
  const range = Math.min(WIDE, Math.max(EVEN, main - quiet))
  return hits.map((f) => Math.min(1, Math.max(0, 1 - (main - loudness(f)) / range)))
}

/** Which of the `hits` (frames) are snares: the network finds drums well, but mixes the two up. A bass drum's sound is deep, a snare's is higher and sharp, each against the song's other hits too. */
function snaresOf(hits: number[], heard: Float32Array): boolean[] {
  const loud = (f: number, kind: number) => heard[HEARD * f + 2 + kind] ?? 0
  const [deep, upper, sharp] = [1, 2, 3].map((kind) =>
    hits.map((f) => {
      let peak = 0
      for (let k = -1; k <= 4; k++) peak = Math.max(peak, loud(f + k, kind))
      return Math.max(0, peak - (loud(f - 7, kind) + loud(f - 6, kind) + loud(f - 5, kind) + loud(f - 4, kind)) / 4)
    }),
  ) as [number[], number[], number[]]
  const usual = (rises: number[]) => ([...rises].sort((a, b) => a - b)[Math.floor(rises.length * 0.9)] ?? 0) + 1e-9
  const [most, mostSharp] = [usual(deep), usual(sharp)]
  return hits.map((_, i) => Math.log(sharp[i]! / mostSharp / (deep[i]! / most + 0.02) + 0.01) + Math.log(upper[i]! / (deep[i]! + 1e-6) + 0.01) > SHARPER)
}
/** Over this, a hit is a snare (see `snaresOf`): set on 144 recordings with separate drums. */
const SHARPER = -0.365

/** Two full lights are at least this far apart (s): three a second at most, more could harm people sensitive to flashes. */
const LIGHTS = 0.35
/** How hard each of the `hits` (frames) is, from about 0 to 1 against the song's others: how loud it is, and how much louder than just before. 0: too close to a harder one, or to a snare, to have more than a soft light (core `lightPush`). */
function powersOf(hits: number[], snares: boolean[], loud: (frame: number, snare: boolean) => number): number[] {
  // Each against its own kind: a bass drum is the louder of the two, however hard the snare is hit.
  const against = (values: number[]) => {
    const [ofKicks, ofSnares] = [false, true].map((snare) => {
      const sorted = values.filter((_, i) => snares[i] === snare).sort((a, b) => a - b)
      const [soft, hard] = [sorted[Math.floor(sorted.length * 0.1)] ?? 0, sorted[Math.floor(sorted.length * 0.95)] ?? 0]
      // Hits all about alike stay so.
      return { hard, range: Math.max(hard - soft, 0.4 * hard) || 1 }
    }) as [{ hard: number; range: number }, { hard: number; range: number }]
    return values.map((value, i) => {
      const { hard, range } = snares[i] ? ofSnares : ofKicks
      return Math.min(1, Math.max(0, 1 - (hard - value) / range))
    })
  }
  // A snare is heard above the deep sound of the bass drum still ringing under it.
  const peaks = hits.map((f, i) => Math.max(...Array.from({ length: 8 }, (_, k) => loud(f - 1 + k, snares[i]!))))
  const loudness = against(peaks)
  const jumps = against(hits.map((f, i) => Math.max(0, peaks[i]! - (loud(f - 6, snares[i]!) + loud(f - 5, snares[i]!) + loud(f - 4, snares[i]!)) / 3)))
  const powers = hits.map((_, i) => Math.max(0.05, (loudness[i]! + jumps[i]!) / 2))
  const lit = new Set<number>()
  const near = (i: number, way: number): boolean => {
    for (let k = i + way; k >= 0 && k < hits.length && Math.abs(hits[k]! - hits[i]!) * FRAME < LIGHTS; k += way) if (lit.has(k)) return true
    return false
  }
  // Too close for both, a snare has the light, not the bass drum before it: it's the one that stands out.
  const first = (i: number) => powers[i]! + (snares[i] ? 1 : 0)
  for (const i of hits.map((_, i) => i).sort((a, b) => first(b) - first(a))) if (!near(i, -1) && !near(i, 1)) lit.add(i)
  return powers.map((power, i) => (lit.has(i) ? power : 0))
}
