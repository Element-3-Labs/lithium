import { describe, expect, it } from 'vitest'
import { hiddenAfter } from '../src/hooks/useHideOnScroll'

describe('a bar that hides on scroll', () => {
  it('hides going down, shows going up, always near the top', () => {
    expect(hiddenAfter(false, 200, 260)).toBe(true)
    expect(hiddenAfter(true, 260, 220)).toBe(false)
    expect(hiddenAfter(true, 80, 30)).toBe(false)
    expect(hiddenAfter(false, 0, 40)).toBe(false)
  })
  it('ignores tiny moves', () => {
    expect(hiddenAfter(true, 300, 297)).toBe(true)
    expect(hiddenAfter(false, 300, 303)).toBe(false)
  })
})
