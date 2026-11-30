import { describe, expect, it } from 'vitest'
import { absolute, normalizeAddress } from '../src/address'

describe('normalizeAddress', () => {
  it('adds the scheme and the default port', () => {
    expect(normalizeAddress('den.local')).toBe('http://den.local:8730')
    expect(normalizeAddress(' 192.168.1.20 ')).toBe('http://192.168.1.20:8730')
    expect(normalizeAddress('192.168.1.20:9000')).toBe('http://192.168.1.20:9000')
  })
  it('keeps https and explicit ports, drops paths', () => {
    expect(normalizeAddress('https://media.example.com/web/')).toBe('https://media.example.com')
    expect(normalizeAddress('http://den:8730/')).toBe('http://den:8730')
  })
  it('refuses nonsense', () => {
    expect(normalizeAddress('')).toBeNull()
    expect(normalizeAddress('http://')).toBeNull()
  })
  it('makes server paths absolute', () => {
    expect(absolute('http://den:8730', '/api/v1/items/1/images/poster')).toBe('http://den:8730/api/v1/items/1/images/poster')
    expect(absolute('http://den:8730', 'https://cdn/x.jpg')).toBe('https://cdn/x.jpg')
  })
})
