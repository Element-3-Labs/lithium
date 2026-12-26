import { describe, expect, it } from 'vitest'
import { throughCache } from '../src/readAhead'

describe('throughCache', () => {
  it('maps a stream to the cache, keeping its path and query', () => {
    expect(throughCache('http://192.168.1.20:8730/api/v1/playback/abc/index.m3u8?t=1', 51234)).toBe(
      'http://127.0.0.1:51234/687474703a2f2f3139322e3136382e312e32303a38373330/api/v1/playback/abc/index.m3u8?t=1',
    )
    expect(throughCache('https://lithium.example.com', 1)).toBe('http://127.0.0.1:1/68747470733a2f2f6c69746869756d2e6578616d706c652e636f6d/')
  })

  it('leaves the URL alone without a cache port, or one it can not read', () => {
    expect(throughCache('http://a:1/x', 0)).toBe('http://a:1/x')
    expect(throughCache('/relative/path', 9)).toBe('/relative/path')
    expect(throughCache('capacitor://localhost/x', 9)).toBe('capacitor://localhost/x')
  })
})
