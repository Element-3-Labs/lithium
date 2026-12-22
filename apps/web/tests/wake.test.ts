import { describe, expect, it } from 'vitest'
import { slept } from '@/lib/wake'

describe('slept', () => {
  it('ticks on time, or slowed down in a background tab: no sleep', () => {
    expect(slept(2_000, 2_000)).toBe(false)
    expect(slept(60_000, 60_000)).toBe(false)
    expect(slept(2_100, 1_900)).toBe(false)
  })
  it('the wall clock jumped while the monotonic one stood still: a sleep', () => {
    expect(slept(600_000, 2_000)).toBe(true)
    expect(slept(8_000, 2_000)).toBe(true)
  })
  it('a gap past a background tab’s longest wait is a sleep, even where both clocks moved (Windows)', () => {
    expect(slept(120_000, 120_000)).toBe(true)
  })
})
