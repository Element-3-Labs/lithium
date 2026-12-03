import { describe, expect, it } from 'vitest'
import { parseRemember } from '../src/lib/remember'

describe('parseRemember', () => {
  const all = { queue: true, position: true, page: true, scroll: true, panel: true }
  it('keeps everything by default', () => {
    expect(parseRemember(null)).toEqual(all)
    expect(parseRemember('{')).toEqual(all)
    expect(parseRemember('null')).toEqual(all)
  })
  it('takes the switches saved, and defaults for the rest', () => {
    expect(parseRemember(JSON.stringify({ position: false, scroll: 'no', extra: true }))).toEqual({ ...all, position: false })
  })
})
