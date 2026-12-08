import { describe, expect, it } from 'vitest'
import { absolute, normalizeAddress, withScheme } from '../src/address'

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
  it('takes https for a public domain name', () => {
    expect(normalizeAddress('lithium.example.com')).toBe('https://lithium.example.com')
    expect(normalizeAddress('lithium.example.com:8730')).toBe('http://lithium.example.com:8730')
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

describe('withScheme', () => {
  it('adds https to public domain names, http on the home network, and keeps a scheme', () => {
    expect(withScheme(' lithium.example.com ')).toBe('https://lithium.example.com')
    expect(withScheme('hooks.slack.com/services/x')).toBe('https://hooks.slack.com/services/x')
    expect(withScheme('192.168.1.10:7878')).toBe('http://192.168.1.10:7878')
    expect(withScheme('localhost:9696/1/api')).toBe('http://localhost:9696/1/api')
    expect(withScheme('den')).toBe('http://den')
    expect(withScheme('nas.local')).toBe('http://nas.local')
    expect(withScheme('[::1]:8191')).toBe('http://[::1]:8191')
    expect(withScheme('http://media.example.com')).toBe('http://media.example.com')
    expect(withScheme('smb://nas/share')).toBe('smb://nas/share')
    expect(withScheme('')).toBe('')
  })
})
