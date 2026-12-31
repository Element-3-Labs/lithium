import { describe, expect, it } from 'vitest'
import { Platter } from './platter'

const RATE = 8000
/** A 200 Hz tone, as an element gives it: nothing while it's paused. */
function player() {
  const platter = new Platter(RATE, 1)
  let song = 0
  let plays = true
  const run = (seconds: number) => {
    const heard: number[] = []
    for (let n = 0; n < (seconds * RATE) / 80; n++) {
      const block = Float32Array.from({ length: 80 }, () => (plays ? Math.sin((2 * Math.PI * 200 * ++song) / RATE + 0.1) : 0))
      const out = [new Float32Array(80), new Float32Array(80)]
      if (platter.process([block], out)) plays = false
      expect(out[1]).toEqual(out[0])
      heard.push(...out[0]!)
    }
    return heard
  }
  return { platter, run, plays: (on: boolean) => (plays = on), playing: () => plays, song: () => song }
}
/** Its waves in a second. */
const pitch = (heard: number[]) => heard.filter((value, i) => i && heard[i - 1]! < 0 && value >= 0).length / (heard.length / RATE)
const jump = (heard: number[]) => Math.max(...heard.slice(1).map((value, i) => Math.abs(value - heard[i]!)))

describe('Platter', () => {
  it('gives the song as it is while nothing happens', () => {
    const { run } = player()
    const heard = run(0.1)
    expect(heard[500]).toBeCloseTo(Math.sin((2 * Math.PI * 200 * 501) / RATE + 0.1), 5)
  })

  it('slows to nothing in a second, the song paused half-way there and heard up to where it is', () => {
    const { platter, run, playing } = player()
    run(0.5)
    platter.slow()
    const first = run(0.4)
    expect(playing()).toBe(true)
    const rest = run(0.6)
    expect(playing()).toBe(false)
    expect(pitch(first.slice(0, 800))).toBeGreaterThan(pitch(rest.slice(0, 1600)))
    expect(Math.max(...run(0.5).map(Math.abs))).toBe(0)
    expect(platter.behind).toBeLessThan(100)
    expect(jump([...first, ...rest])).toBeLessThan(0.17)
  })

  it('gathers speed again once the song is there, then catches up with it', () => {
    const { platter, run, plays } = player()
    run(0.5)
    platter.slow()
    run(1.2)
    platter.start(false)
    // The song takes a while to come.
    expect(Math.max(...run(0.5).map(Math.abs))).toBe(0)
    plays(true)
    const heard = run(1.06)
    expect(pitch(heard.slice(0, 2000))).toBeLessThan(60)
    expect(pitch(heard.slice(-1600))).toBeGreaterThan(170)
    expect(jump(heard)).toBeLessThan(0.17)
    expect(platter.behind / RATE).toBeCloseTo(0.56, 1)
    run(60)
    expect(platter.behind).toBeLessThanOrEqual(1)
  })

  it('leaves out the scrap of the song that comes before a gap', () => {
    const { platter, run, plays } = player()
    run(0.5)
    platter.slow()
    run(1.2)
    platter.start(false)
    plays(true)
    run(0.03)
    plays(false)
    expect(Math.max(...run(0.1).map(Math.abs))).toBe(0)
    plays(true)
    const heard = run(1.1)
    expect(jump(heard)).toBeLessThan(0.17)
    expect(pitch(heard.slice(-1600))).toBeGreaterThan(170)
    expect(platter.behind / RATE).toBeLessThan(0.6)
  })

  it('goes on from its speed when it’s started while it slows, before or after the song is paused', () => {
    for (const after of [0.3, 0.8]) {
      const { platter, run, plays } = player()
      run(0.5)
      platter.slow()
      const before = run(after)
      platter.start(false)
      plays(true)
      const heard = run(1)
      expect(jump([...before, ...heard])).toBeLessThan(0.17)
      expect(pitch(heard.slice(-1600))).toBeGreaterThan(190)
    }
  })

  it('starts slowly after a pause made some other way, and leaves all behind when reset', () => {
    const { platter, run } = player()
    run(0.5)
    platter.start(true)
    expect(pitch(run(0.25))).toBeLessThan(60)
    platter.reset()
    expect(platter.behind).toBe(0)
    expect(pitch(run(0.5))).toBeCloseTo(200, -1)
  })
})
