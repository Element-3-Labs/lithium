import { describe, expect, it } from 'vitest'
import { vinylLight } from '../src/vinyl'

describe('vinylLight', () => {
  it('is the album’s hue, else Lithium’s orange', () => {
    expect(vinylLight({ background: '#08131a', accent: '#80c8ff' })).toMatch(/^#[0-9a-f]{6}$/)
    expect(vinylLight(null)).not.toBe(vinylLight({ background: '#08131a', accent: '#80c8ff' }))
  })
  it('has no hue for a white or grey one', () => {
    for (const accent of ['#ffffff', '#8a8a8c']) expect(vinylLight({ background: '#242424', accent })).toBe('#9e9e9e')
  })
})
