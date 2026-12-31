import { describe, expect, it } from 'vitest'
import { DRUMS_LAYERS, DRUMS_RATE, drumsWeights, hearDrums, pickDrums } from '../src/drums'

/** A song at 8 kHz: each letter of `bar` a sixteenth note at `bpm`: `x` a bass drum, `s` a snare, `b` a held bass note. */
function song(bpm: number, bar: string, bars: number) {
  const rate = 8000
  const step = 15 / bpm
  const samples = new Float32Array(Math.ceil((bars * bar.length * step + 1) * rate))
  const drums: number[] = []
  const snares: number[] = []
  let seed = 7
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  const sounds: Record<string, [number, (t: number) => number]> = {
    x: [0.25, (t) => 0.8 * Math.sin(2 * Math.PI * (50 * t + 2 * (1 - Math.exp(-t / 0.03)))) * Math.exp(-t / 0.08)],
    s: [0.2, (t) => (0.6 * Math.sin(2 * Math.PI * 190 * t) + 0.4 * noise()) * Math.exp(-t / 0.06)],
    b: [2 * step, (t) => 0.2 * Math.sin(2 * Math.PI * 65 * t) * Math.min(1, t / 0.02, (2 * step - t) / 0.02)],
  }
  for (let i = 0; i < bars * bar.length; i++) {
    const at = 0.5 + i * step
    const sound = sounds[bar[i % bar.length]!]
    if (bar[i % bar.length] === 'x') drums.push(at)
    if (bar[i % bar.length] === 's') snares.push(at)
    if (sound) for (let k = 0; k < sound[0] * rate; k++) samples[Math.round(at * rate) + k]! += sound[1](k / rate)
  }
  return { samples, drums, snares }
}

const pause = async () => {}
const read = async (samples: Float32Array) => pickDrums(await hearDrums(samples, pause), pause)
const find = async (samples: Float32Array) => (await read(samples)).kicks
const near = (list: number[], at: number) => list.some((other) => Math.abs(other - at) < 0.05)

describe('drums of a song', () => {
  // One each: all in one test, they pass its time limit on a busy machine.
  it.each([[120, 'x...s...x...s...'], [92, 'x..x....x...s...'], [128, 'x..x..b.x..x..b.'], [100, 'x...b...s...b...'], [66, 'x...s.x..x.x....']] as const)('finds the bass drums from the first one, with the snares between, and not the bass notes (%i, %s)', async (bpm, bar) => {
    const { samples, drums, snares } = song(bpm, bar, 8)
    const found = await find(samples)
    expect(drums.filter((at) => near(found, at)).length / drums.length).toBeGreaterThan(0.9)
    expect(found.filter((at) => near([...drums, ...snares], at)).length / found.length).toBeGreaterThan(0.9)
    expect(near(found, drums[0]!)).toBe(true)
  })
  it('leaves out snares in a quick run, not those on their own', async () => {
    const { samples, snares } = song(120, 'x.......s.......x.......ssssssss', 5)
    const found = await find(samples)
    const alone = snares.filter((at) => !snares.some((other) => other !== at && Math.abs(other - at) < 0.2))
    expect(alone.filter((at) => near(found, at)).length).toBeGreaterThan(alone.length - 2)
    expect(snares.filter((at) => !alone.includes(at) && near(found, at)).length).toBeLessThan((snares.length - alone.length) * 0.15)
  })
  it('finds none in silence, nor in held notes', async () => {
    expect(await find(new Float32Array(DRUMS_RATE * 2))).toEqual([])
    expect(await find(new Float32Array(0))).toEqual([])
    expect((await find(song(90, 'b...b.b.', 12).samples)).length).toBeLessThan(5)
  })
  it('says how hard each hits, and gives the light to the harder of two close ones', async () => {
    const { samples, drums } = song(120, 'x.......x.......', 10)
    // Every other bass drum at a third of its strength.
    drums.forEach((at, i) => { if (i % 2) for (let k = Math.round(at * DRUMS_RATE) - 80; k < (at + 0.4) * DRUMS_RATE; k++) samples[k]! /= 3 })
    const { kicks, powers } = await read(samples)
    const power = (at: number) => powers![kicks.findIndex((kick) => Math.abs(kick - at) < 0.05)]
    const [hard, soft] = [0, 1].map((odd) => drums.filter((_, i) => i % 2 === odd).map(power).filter((x) => x !== undefined))
    expect(Math.min(...hard!)).toBeGreaterThan(Math.max(...soft!) + 0.3)
    const quick = await read(song(140, 'x.x.x.x.x.x.x.x.', 6).samples)
    const lit = quick.kicks.filter((_, i) => quick.powers![i]! > 0)
    expect(lit.length).toBeGreaterThan(5)
    lit.forEach((at, i) => i && expect(at - lit[i - 1]!).toBeGreaterThan(0.334))
  })
  it('gives the light to a snare rather than to the louder bass drum just before it', async () => {
    const { samples, snares } = song(104, 'x.......x.s.....', 8)
    const { kicks, powers } = await read(samples)
    const lit = kicks.filter((_, i) => powers![i]! > 0)
    expect(snares.filter((at) => near(lit, at)).length).toBeGreaterThan(snares.length * 0.8)
  })
  it('says which are snares', async () => {
    const { samples, drums } = song(120, 'x...s...x...s...', 8)
    const { kicks, snares } = await read(samples)
    const right = kicks.filter((at, i) => snares![i] !== near(drums, at)).length
    expect(right / kicks.length).toBeGreaterThan(0.9)
  })
  it('says how strong the song is at each drum: its quiet part against its main one', async () => {
    const { samples } = song(120, 'x...s...x...s...', 16)
    const half = samples.length / 2
    for (let i = 0; i < half; i++) samples[i]! *= 0.35
    const { kicks, energies } = await read(samples)
    const of = (from: number, to: number) => energies!.filter((_, i) => kicks[i]! > from && kicks[i]! < to)
    const change = half / DRUMS_RATE
    expect(Math.max(...of(0, change - 2))).toBeLessThan(0.3)
    expect(Math.min(...of(change, 2 * change - 2))).toBeGreaterThan(0.8)
    // Even all along: strong all along.
    expect(Math.min(...(await read(song(120, 'x...s...x...s...', 8).samples)).energies!.slice(0, -4))).toBeGreaterThan(0.7)
  })
  it('has a number for each of its weights', () => {
    expect(drumsWeights().length).toBe(DRUMS_LAYERS.reduce((sum, { from, to, wide }) => sum + from * to * wide + to, 0))
  })
})
