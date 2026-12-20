import { beforeEach, describe, expect, it } from 'vitest'
import { entryKey, sessionMap } from './sessionMap'

const isNumber = (v: unknown): v is number => typeof v === 'number'

describe('sessionMap', () => {
  beforeEach(() => sessionStorage.clear())

  it('survives a reload (a new map over the same storage)', () => {
    sessionMap('t', isNumber).set('a', 120)
    expect(sessionMap('t', isNumber).get('a')).toBe(120)
  })

  it('keeps only the most recently set entries', () => {
    const m = sessionMap('t', isNumber, 2)
    m.set('a', 1)
    m.set('b', 2)
    m.set('a', 3)
    m.set('c', 4)
    const again = sessionMap('t', isNumber, 2)
    expect([again.get('a'), again.get('b'), again.get('c')]).toEqual([3, undefined, 4])
  })

  it('ignores a bad stored value', () => {
    sessionStorage.setItem('t', '{not json')
    expect(sessionMap('t', isNumber).get('a')).toBeUndefined()
    sessionStorage.setItem('t', JSON.stringify([['a', 'x'], ['b', 5], 'junk', [1, 2]]))
    const m = sessionMap('t', isNumber)
    expect([m.get('a'), m.get('b')]).toEqual([undefined, 5])
  })
})

describe('entryKey', () => {
  it('keeps the shared "default" entry apart per load, and other keys as they are', () => {
    expect(entryKey('k3x9')).toBe('k3x9')
    expect(entryKey('default')).toMatch(/^default:.+/)
    expect(entryKey('default')).toBe(entryKey('default'))
  })
})
