import { describe, expect, it } from 'vitest'
import { parseRemember, reopensOn } from '../src/lib/remember'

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

describe('reopensOn', () => {
  it('reopens on a page of the app', () => {
    expect(reopensOn('/music/albums')).toBe(true)
    expect(reopensOn('/title/12?season=2')).toBe(true)
  })
  it('never on Home, sign-in pages or the desktop tray and voice windows', () => {
    for (const path of ['/', '/login', '/connect', '/profiles', '/voice', '/tray']) expect(reopensOn(path)).toBe(false)
  })
})
