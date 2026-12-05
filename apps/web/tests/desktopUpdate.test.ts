import { describe, expect, it } from 'vitest'
import { updateProgress } from '@/lib/desktop'

describe('updateProgress', () => {
  it('shows the percent and sizes', () => {
    expect(updateProgress(31 * 1024 * 1024, 74 * 1024 * 1024)).toEqual({ percent: 41, line: expect.stringMatching(/^41% · 31(\.0)? MB of 74(\.0)? MB$/) })
  })

  it('never passes 100%', () => {
    expect(updateProgress(120, 100).percent).toBe(100)
  })

  it('shows only what arrived when the size is unknown', () => {
    expect(updateProgress(5 * 1024 * 1024, null)).toEqual({ percent: null, line: expect.stringMatching(/^5(\.0)? MB$/) })
    expect(updateProgress(10, 0).percent).toBeNull()
  })
})
