import type { Schemas } from '@lithium/api-client'
import { describe, expect, it } from 'vitest'
import { seedLeft } from './seedGoal'

const d = { ratio: 0.6 } as Schemas['Download']
const goal = (g: Partial<Schemas['SeedGoal']>): Schemas['SeedGoal'] => ({ ratio: 0, minutes: 0, both: false, seeded_minutes: 0, ...g })

describe('seedLeft', () => {
  it("says what's left of the ratio, the time, or both", () => {
    expect(seedLeft(d, goal({ ratio: 1 }))).toBe('Shares ratio 0.40 more')
    expect(seedLeft(d, goal({ minutes: 120, seeded_minutes: 60 }))).toBe('Shares 1 h more')
    expect(seedLeft(d, goal({ ratio: 1, minutes: 120, seeded_minutes: 60, both: true }))).toBe('Shares ratio 0.40 and 1 h more')
    expect(seedLeft(d, goal({ ratio: 1, minutes: 120, seeded_minutes: 60 }))).toBe('Shares ratio 0.40 or 1 h more')
  })
  it('never goes below zero, and no goal shares for good', () => {
    expect(seedLeft({ ratio: 3 } as Schemas['Download'], goal({ ratio: 1 }))).toBe('Shares ratio 0.00 more')
    expect(seedLeft(d, goal({}))).toBe('Shares for good')
  })
})
