import { describe, expect, it, vi } from 'vitest'

vi.mock('react-native-reanimated', () => ({ makeMutable: (value: number) => ({ value }) }))
const { stillIn, STILL } = await import('./scrolling')

describe('stillIn', () => {
  it('waits until the lists have been still for STILL', () => {
    expect(stillIn(1000, 950)).toBe(STILL - 50)
    expect(stillIn(1000, 1000 - STILL)).toBe(0)
    expect(stillIn(1000, 0)).toBe(0)
  })
})
