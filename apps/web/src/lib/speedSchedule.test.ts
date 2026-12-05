import { describe, expect, it } from 'vitest'
import { describeSchedule, FULL_WEEK, paintHours } from './speedSchedule'

describe('speed schedule', () => {
  it('paints hours, ignoring ones outside the week', () => {
    const week = paintHours(FULL_WEEK, [0, 1, 167, 168, -1], 'L')
    expect(week).toHaveLength(168)
    expect(week.slice(0, 3)).toBe('LLF')
    expect(week[167]).toBe('L')
    // A bad schedule starts over from full speed.
    expect(paintHours('F', [2], 'O').slice(0, 3)).toBe('FFO')
  })

  it('describes the week', () => {
    expect(describeSchedule(FULL_WEEK)).toBe('Full speed all week')
    const days = Array.from({ length: 7 }, (_, d) => Array.from({ length: 15 }, (_, h) => d * 24 + 8 + h)).flat()
    expect(describeSchedule(paintHours(FULL_WEEK, days, 'L'))).toBe('Limited 08:00–23:00 every day')
    expect(describeSchedule(paintHours(FULL_WEEK, [0, 1, 30], 'O'))).toBe('3 h without transfer a week')
  })
})
