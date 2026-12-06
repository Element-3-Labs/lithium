import { describe, expect, it } from 'vitest'
import { toggleLanguage } from '../src/lib/languageChoice'

describe('toggleLanguage', () => {
  it('keeps the offered order, whatever order languages are chosen in', () => {
    expect(toggleLanguage(['fre', 'eng', 'ita'], ['ita'], 'fre', true)).toEqual(['fre', 'ita'])
    expect(toggleLanguage(['fre', 'eng'], ['fre', 'eng'], 'fre', false)).toEqual(['eng'])
  })

  it('keeps a chosen language no longer offered, last, until unchecked', () => {
    expect(toggleLanguage(['fre'], ['swe'], 'fre', true)).toEqual(['fre', 'swe'])
    expect(toggleLanguage(['fre'], ['fre', 'swe'], 'swe', false)).toEqual(['fre'])
  })
})
