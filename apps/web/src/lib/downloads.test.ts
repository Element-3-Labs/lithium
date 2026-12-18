import { describe, expect, it } from 'vitest'
import { magnetLink } from './downloads'

describe('magnetLink', () => {
  it('names the hash, the name and each tracker, encoded', () => {
    expect(magnetLink('abc123', 'A Film (2024)', ['udp://t.example:80/announce'])).toBe('magnet:?xt=urn:btih:abc123&dn=A%20Film%20(2024)&tr=udp%3A%2F%2Ft.example%3A80%2Fannounce')
    expect(magnetLink('abc123', 'x', [])).toBe('magnet:?xt=urn:btih:abc123&dn=x')
  })
})
