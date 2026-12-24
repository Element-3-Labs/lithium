import { describe, expect, it } from 'vitest'
import { createMembrane, MEMBRANE_SWING } from '../src/membrane'

const FRAME = 1 / 60
/** Runs `seconds` of frames, giving the level at each moment; returns every scale. */
function run(membrane: ReturnType<typeof createMembrane>, seconds: number, level: (t: number) => number | null, on = true) {
  const out: number[] = []
  for (let t = 0; t < seconds; t += FRAME) out.push(membrane.step(level(t), FRAME, on))
  return out
}
/** A kick drum: a short burst every half second over a quieter bass line. */
const kicks = (loudness: number) => (t: number) => loudness * (t % 0.5 < 0.08 ? 1 : 0.2)

describe('membrane', () => {
  it('rests at 1 with nothing to hear, or in silence', () => {
    const m = createMembrane()
    expect(run(m, 1, () => null).at(-1)).toBe(1)
    expect(run(m, 1, () => 0).at(-1)).toBeCloseTo(1, 5)
  })

  it('a kick pushes out, then springs back between kicks', () => {
    const m = createMembrane()
    run(m, 2, kicks(0.2))
    const beat = run(m, 0.5, kicks(0.2))
    const most = Math.max(...beat)
    expect(most).toBeGreaterThan(1 + MEMBRANE_SWING / 3)
    // Between kicks it springs back to near rest.
    expect(Math.min(...beat)).toBeLessThan(1 + MEMBRANE_SWING / 6)
  })

  it('stays within its swing whatever comes in', () => {
    const m = createMembrane()
    const all = run(m, 5, (t) => (Math.sin(t * 40) > 0 ? 5 : 0))
    expect(Math.max(...all)).toBeLessThanOrEqual(1 + MEMBRANE_SWING)
    expect(Math.min(...all)).toBeGreaterThanOrEqual(1 - MEMBRANE_SWING / 3)
    // A NaN or a huge gap between frames doesn't fling it.
    expect(m.step(Number.NaN, 10, true)).toBeLessThanOrEqual(1 + MEMBRANE_SWING)
  })

  it('quiet and loud masters swing alike', () => {
    const quiet = Math.max(...run(createMembrane(), 3, kicks(0.02)).slice(-30))
    const loud = Math.max(...run(createMembrane(), 3, kicks(0.4)).slice(-30))
    expect(Math.abs(quiet - loud)).toBeLessThan(0.01)
  })

  it('a steady bass line does not hold the cover out', () => {
    expect(run(createMembrane(), 3, () => 0.2).at(-1)).toBeLessThan(1 + MEMBRANE_SWING / 3)
  })

  it('turning off or pausing glides back to 1 instead of snapping', () => {
    const m = createMembrane()
    run(m, 2, kicks(0.2))
    const off = run(m, 0.6, kicks(0.2), false)
    // No jump from one frame to the next…
    const steps = off.slice(1).map((s, i) => Math.abs(s - off[i]!))
    expect(Math.max(...steps)).toBeLessThan(MEMBRANE_SWING / 2)
    // …and at rest after ~300 ms.
    expect(off.at(-1)).toBeCloseTo(1, 2)
  })
})
