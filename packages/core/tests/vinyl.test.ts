import { describe, expect, it } from 'vitest'
import { ARM, ARM_FROM, ARM_JUMP, ARM_TO, armAngle, vinylLight } from '../src/vinyl'

/** The needle, from the record's middle, in label radii. */
const needle = (angle: number, along = ARM.length) => {
  const turn = (angle * Math.PI) / 180
  return { x: ARM.x + along * Math.cos(turn), y: ARM.y + along * Math.sin(turn) }
}
const radius = (angle: number, along?: number) => Math.hypot(...(Object.values(needle(angle, along)) as [number, number]))

describe('armAngle', () => {
  it('goes from the outer grooves to the label, always inwards', () => {
    const radii = Array.from({ length: 101 }, (_, i) => radius(armAngle(i * 2, 200)))
    expect(radii[0]).toBeCloseTo(ARM_FROM)
    expect(radii[100]).toBeCloseTo(ARM_TO)
    for (let i = 1; i < radii.length; i++) expect(radii[i]).toBeLessThan(radii[i - 1]!)
  })
  it('keeps the head at the top right, and the whole arm off the label', () => {
    for (let at = 0; at <= 200; at += 10) {
      const angle = armAngle(at, 200)
      expect(needle(angle).x).toBeGreaterThan(0.5)
      expect(needle(angle).y).toBeLessThan(-1)
      for (let along = 0; along <= ARM.length; along += 0.01) expect(radius(angle, along)).toBeGreaterThan(1.05)
    }
  })
  it('creeps, never jumps, as even a song of 12 s plays', () => {
    for (let at = 1; at <= 12; at++) expect(armAngle(at, 12) - armAngle(at - 1, 12)).toBeLessThan(ARM_JUMP)
  })
  it('stays at the start without a known end, and on the record past it', () => {
    for (const duration of [0, NaN, Infinity]) expect(armAngle(30, duration)).toBe(armAngle(0, 200))
    expect(armAngle(210, 200)).toBe(armAngle(200, 200))
    expect(armAngle(-1, 200)).toBe(armAngle(0, 200))
  })
})

describe('vinylLight', () => {
  it('is the album’s hue, else Lithium’s orange', () => {
    expect(vinylLight({ background: '#08131a', accent: '#80c8ff' })).toMatch(/^#[0-9a-f]{6}$/)
    expect(vinylLight(null)).not.toBe(vinylLight({ background: '#08131a', accent: '#80c8ff' }))
  })
  it('has no hue for a white or grey one', () => {
    for (const accent of ['#ffffff', '#8a8a8c']) expect(vinylLight({ background: '#242424', accent })).toBe('#9e9e9e')
  })
})
