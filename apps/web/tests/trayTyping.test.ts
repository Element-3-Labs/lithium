import { describe, expect, it } from 'vitest'
import { typesToSearch } from '../src/pages/tray'

const key = (key: string, more: Partial<KeyboardEvent> = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, target: document.body, ...more })

describe('typing in the tray opens the search', () => {
  it('letters and digits, accented ones too', () => {
    for (const k of ['m', 'M', '7', 'é', 'ß']) expect(typesToSearch(key(k)), k).toBe(true)
  })
  it('not keys, shortcuts or punctuation', () => {
    for (const k of [' ', 'Escape', 'Enter', 'ArrowDown', 'Tab', '-', '.']) expect(typesToSearch(key(k)), k).toBe(false)
    expect(typesToSearch(key('k', { metaKey: true }))).toBe(false)
    expect(typesToSearch(key('k', { ctrlKey: true }))).toBe(false)
    expect(typesToSearch(key('k', { altKey: true }))).toBe(false)
  })
  it('not while typing in a field', () => {
    const input = document.createElement('input')
    document.body.append(input)
    expect(typesToSearch(key('m', { target: input }))).toBe(false)
  })
})
