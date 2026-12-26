import { describe, expect, it, vi } from 'vitest'

vi.mock('expo', () => ({ requireOptionalNativeModule: () => null }))
const { held, readAheadUrl } = await import('./readAhead')

describe('readAhead without the native module (Android TV, Expo Go)', () => {
  it('plays every stream from the server, and holds nothing', () => {
    expect(readAheadUrl('http://a:1/api/v1/playback/s/index.m3u8', true)).toBe('http://a:1/api/v1/playback/s/index.m3u8')
    expect(readAheadUrl('http://a:1/api/v1/playback/s/file', false)).toBe('http://a:1/api/v1/playback/s/file')
    expect(held('s', 10)).toBeNull()
  })
})
