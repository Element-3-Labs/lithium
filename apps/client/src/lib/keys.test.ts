import { describe, expect, it } from 'vitest'
import { nearest } from './keys.web'

const rect = (left: number, top: number, w = 100, h = 100) => ({ left, top, width: w, height: h, right: left + w, bottom: top + h, x: left, y: top, toJSON: () => ({}) }) as DOMRect
const el = (name: string) => ({ name }) as unknown as HTMLElement

describe('spatial focus', () => {
  const a = el('a')
  const right = el('right')
  const below = el('below')
  const far = el('far-diagonal')
  const candidates = [
    { el: right, rect: rect(120, 0) },
    { el: below, rect: rect(0, 120) },
    { el: far, rect: rect(130, 300) },
  ]
  it('moves to the closest item in the direction, keeping the row', () => {
    expect(nearest(rect(0, 0), candidates, 'ArrowRight')).toBe(right)
    expect(nearest(rect(0, 0), candidates, 'ArrowDown')).toBe(below)
    expect(nearest(rect(0, 0), candidates, 'ArrowLeft')).toBeNull()
    expect(a).toBeTruthy()
  })
})
