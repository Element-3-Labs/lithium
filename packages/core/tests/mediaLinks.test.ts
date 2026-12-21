import { describe, expect, it } from 'vitest'
import { appLink, parseShareLink, pathServer, publicAddress, shareLink } from '../src/mediaLinks'

describe('publicAddress', () => {
  it('keeps addresses reachable from outside', () => {
    expect(publicAddress('https://media.example.com')).toBe('https://media.example.com')
    expect(publicAddress('https://example.com/lithium/')).toBe('https://example.com/lithium')
    expect(publicAddress('http://203.0.113.7:8730')).toBe('http://203.0.113.7:8730')
  })
  it('drops home and private addresses', () => {
    for (const a of [
      'http://localhost:8730',
      'http://den:8730',
      'http://den.local:8730',
      'http://nas.lan',
      'http://box.home.arpa',
      'http://192.168.1.10:8730',
      'http://10.0.0.2',
      'http://172.20.1.1',
      'http://127.0.0.1:8730',
      'http://100.101.2.3',
      'http://169.254.1.1',
      'http://[fd12::1]:8730',
      'http://[fe80::1]',
      'http://[::1]:8730',
      'ftp://media.example.com',
      'not an address',
    ])
      expect(publicAddress(a), a).toBeNull()
  })
})

describe('share links', () => {
  const key = 'abcd1234'
  it('round-trips a page', () => {
    const link = shareLink('https://media.example.com/', `/title/s-${key}-42`)
    expect(link).toBe(`https://lithium.stream/open#https://media.example.com/title/s-${key}-42`)
    expect(parseShareLink(link)).toEqual({ address: 'https://media.example.com', path: `/title/s-${key}-42` })
    expect(parseShareLink(appLink(`https://example.com/lithium/people/${key}/7`))).toEqual({ address: 'https://example.com/lithium', path: `/people/${key}/7` })
  })
  it('refuses what is not a Lithium page', () => {
    for (const l of [
      'https://lithium.stream/open#https://evil.example/login',
      'https://lithium.stream/open#javascript:alert(1)//title/s-a-1',
      'https://lithium.stream/open#https://user:pw@evil.example/title/s-a-1',
      'https://lithium.stream/open#https://evil.example/title/s-a-1/extra',
      'https://lithium.stream/open#',
      'https://lithium.stream/open',
    ])
      expect(parseShareLink(l), l).toBeNull()
  })
  it('names the server of a page', () => {
    expect(pathServer(`/title/s-${key}-42`)).toBe(key)
    expect(pathServer(`/playlists/${key}/3`)).toBe(key)
    expect(pathServer('/title/tmdb-movie-5')).toBeNull()
  })
})
