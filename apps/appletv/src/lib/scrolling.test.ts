import { describe, expect, it, vi } from 'vitest'

vi.mock('react-native-reanimated', () => ({ makeMutable: (value: number) => ({ value }) }))
const { stillIn, SCROLL_MS } = await import('./scrolling')

describe('stillIn', () => {
  it('waits for the scroll to be over, then a moment', () => {
    expect(stillIn(1000, 1000)).toBe(SCROLL_MS + 50)
    expect(stillIn(1000 + SCROLL_MS, 1000)).toBe(50)
    expect(stillIn(1000 + SCROLL_MS + 50, 1000)).toBe(0)
    expect(stillIn(1000, 0)).toBe(0)
  })
})
