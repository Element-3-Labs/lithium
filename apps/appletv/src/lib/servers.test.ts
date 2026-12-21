import { describe, expect, it } from 'vitest'
import { canTurnOff, entryFor, inUse, parseServers, patchServer, primary, putServer, removeServer, type ServerEntry, serialize, signingInto, tokenKey } from './servers'

const server = (key: string, over: Partial<ServerEntry> = {}): ServerEntry => ({ key, url: `http://${key}.local:8730`, name: key, token: `t-${key}`, user: null, ...over })
const keys = (list: ServerEntry[]) => list.map((s) => s.key)

describe('the server list', () => {
  it('adds a server at the end, and finds one again in its place', () => {
    const list = putServer([server('a')], server('b'))
    expect(keys(list)).toEqual(['a', 'b'])
    const again = putServer(list, server('a', { url: 'http://new:8730', token: null }))
    expect(keys(again)).toEqual(['a', 'b'])
    expect(again[0]!.url).toBe('http://new:8730')
  })

  it('changes and removes a server by key, an unknown key changing nothing', () => {
    const list = [server('a'), server('b')]
    expect(patchServer(list, 'b', { disabled: true })[1]!.disabled).toBe(true)
    expect(patchServer(list, 'z', { disabled: true })).toEqual(list)
    expect(keys(removeServer(list, 'a'))).toEqual(['b'])
  })

  it('uses a server signed in and turned on, even before it answers', () => {
    expect(inUse(server('a'))).toBe(true)
    expect(inUse(server('a', { token: null }))).toBe(false)
    expect(inUse(server('a', { disabled: true }))).toBe(false)
  })
})

describe('which server', () => {
  const list = [server('off', { disabled: true }), server('out', { token: null }), server('mine'), server('friend')]

  it('the primary one is the first in use, else the first', () => {
    expect(primary(list)?.key).toBe('mine')
    expect(primary([server('out', { token: null })])?.key).toBe('out')
    expect(primary([])).toBeNull()
  })

  it('a page names its server by key; an unknown key is the primary one', () => {
    expect(entryFor(list, 'friend')?.key).toBe('friend')
    expect(entryFor(list, 'off')?.key).toBe('off')
    expect(entryFor(list, '-')?.key).toBe('mine')
    expect(entryFor(list, null)?.key).toBe('mine')
  })

  it('signs in to the server being added, else to the first while none is in use', () => {
    expect(signingInto(list, 'friend')?.key).toBe('friend')
    expect(signingInto(list, null)).toBeNull()
    expect(signingInto([server('a', { token: null }), server('b', { token: null })], null)?.key).toBe('a')
  })
})

describe('turning a server off', () => {
  it('keeps the last one in use on', () => {
    const list = [server('a'), server('b'), server('c', { token: null })]
    expect(canTurnOff(list, 'a')).toBe(true)
    const one = patchServer(list, 'b', { disabled: true })
    expect(canTurnOff(one, 'a')).toBe(false)
    // One not in use can always go off (and a turned-off one back on).
    expect(canTurnOff(one, 'c')).toBe(true)
  })
})

describe('keeping the list', () => {
  it('keeps no token or account in the list itself', () => {
    const kept = serialize([server('a', { user: { id: 1 } as ServerEntry['user'], disabled: true }), server('b')])
    expect(kept).not.toContain('t-a')
    expect(parseServers(kept)).toEqual([
      { key: 'a', url: 'http://a.local:8730', name: 'a', disabled: true },
      { key: 'b', url: 'http://b.local:8730', name: 'b' },
    ])
  })

  it('keeps the address the person gave and the home address learned, not the one in use', () => {
    const kept = serialize([server('a', { url: 'http://192.168.1.9:8730', address: 'https://a.example.com', home: 'http://192.168.1.9:8730' })])
    expect(parseServers(kept)).toEqual([{ key: 'a', url: 'https://a.example.com', name: 'a', home: 'http://192.168.1.9:8730' }])
  })

  it('reads a damaged list as empty, and drops entries without a key or address', () => {
    expect(parseServers(null)).toEqual([])
    expect(parseServers('{oops')).toEqual([])
    expect(parseServers('{"key":"a"}')).toEqual([])
    expect(parseServers('[{"key":"a"},{"url":"http://x"},{"key":"b","url":"http://b","name":3}]')).toEqual([{ key: 'b', url: 'http://b', name: '' }])
  })

  it('names each token in the secure store with the characters it allows', () => {
    expect(tokenKey('k3y.A-b_c')).toBe('token.k3y.A-b_c')
    expect(tokenKey('http://den.local:8730')).toBe('token.http___den.local_8730')
  })
})
