import { describe, expect, it } from 'vitest'
import { allow, LIMIT } from '../functions/lib/limit'

/** An in-memory stand-in for caches.default (expiry is left to `allow`'s own window check). */
function fakeCache() {
  const store = new Map<string, string>()
  return {
    store,
    match: async (key: RequestInfo | URL) => {
      const body = store.get(String(key))
      return body === undefined ? undefined : new Response(body)
    },
    put: async (key: RequestInfo | URL, res: Response) => {
      store.set(String(key), await res.text())
    },
  }
}

describe('allow', () => {
  it(`accepts ${LIMIT} messages an hour, then refuses`, async () => {
    const cache = fakeCache()
    for (let i = 0; i < LIMIT; i++) expect(await allow(cache, '203.0.113.7', 1000 + i)).toBe(true)
    expect(await allow(cache, '203.0.113.7', 2000)).toBe(false)
    expect(await allow(cache, '198.51.100.1', 2000)).toBe(true)
  })

  it('accepts again once the hour is over', async () => {
    const cache = fakeCache()
    for (let i = 0; i <= LIMIT; i++) await allow(cache, '203.0.113.7', 0)
    expect(await allow(cache, '203.0.113.7', 3_600_000)).toBe(true)
  })

  it('counts each endpoint apart, with its own limit', async () => {
    const cache = fakeCache()
    for (let i = 0; i < LIMIT; i++) await allow(cache, '203.0.113.7', 0)
    const usage = { name: 'usage', limit: 2 }
    expect(await allow(cache, '203.0.113.7', 0, usage)).toBe(true)
    expect(await allow(cache, '203.0.113.7', 0, usage)).toBe(true)
    expect(await allow(cache, '203.0.113.7', 0, usage)).toBe(false)
  })

  it('never stores the address', async () => {
    const cache = fakeCache()
    await allow(cache, '203.0.113.7')
    const [key, body] = [...cache.store][0]!
    expect(key).not.toContain('203.0.113.7')
    expect(body).not.toContain('203.0.113.7')
    expect(key).toMatch(/\/[0-9a-f]{64}$/)
  })
})
