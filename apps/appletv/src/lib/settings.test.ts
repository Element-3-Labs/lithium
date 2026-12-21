import { describe, expect, it, vi } from 'vitest'

vi.mock('./storage', () => ({ storage: { get: async () => null, set: async () => {}, remove: async () => {} } }))

const { parseCrossfade } = await import('./crossfade')
const { parseRemember } = await import('./remember')

describe('parseCrossfade', () => {
  it('keeps whole seconds up to 12, with defaults for what is wrong', () => {
    expect(parseCrossfade({ seconds: 4.4, albums: false })).toEqual({ seconds: 4, albums: false, videos: 0 })
    expect(parseCrossfade({ seconds: 40, videos: 3.6 })).toEqual({ seconds: 12, albums: true, videos: 4 })
    expect(parseCrossfade('nope')).toEqual({ seconds: 0, albums: true, videos: 0 })
    expect(parseCrossfade({ seconds: -1, albums: 'yes' })).toEqual({ seconds: 0, albums: true, videos: 0 })
  })
})

describe('parseRemember', () => {
  it('is on by default and keeps the saved choices', () => {
    expect(parseRemember(null)).toEqual({ queue: true, position: true })
    expect(parseRemember('{"queue":false}')).toEqual({ queue: false, position: true })
    expect(parseRemember('broken')).toEqual({ queue: true, position: true })
  })
})
