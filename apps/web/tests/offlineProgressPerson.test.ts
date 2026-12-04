import type { Schemas } from '@lithium/api-client'
import { describe, expect, it, vi } from 'vitest'

const records = new Map<string, unknown>()
vi.mock('../src/lib/offline/db', () => ({
  all: async (prefix: string) => [...records].filter(([k]) => k.startsWith(prefix)).map(([, v]) => v),
  put: async (key: string, value: unknown) => void records.set(key, value),
  remove: async (key: string) => void records.delete(key),
}))
const { flushProgress, queueProgress } = await import('../src/lib/offline/progress')
const { patchServer, putServer } = await import('../src/lib/servers')

const as = (uid: string) => ({ uid }) as Schemas['User']

describe('plays made offline, on a shared device', () => {
  it('go out only while the person who played them is signed in', async () => {
    putServer({ key: 's', url: 'http://s', name: 'S', token: 'lit_a', user: as('alex') })
    await queueProgress('s', 7, 60, 3600)
    const sent: string[] = []
    vi.stubGlobal('fetch', async (request: Request) => {
      sent.push(request.headers.get('authorization') ?? '')
      return new Response(null, { status: 204 })
    })
    patchServer('s', { token: 'lit_k', user: as('kid') })
    await flushProgress()
    expect(sent).toEqual([])
    expect(records.size).toBe(1)
    patchServer('s', { token: 'lit_a', user: as('alex') })
    await flushProgress()
    expect(sent).toEqual(['Bearer lit_a'])
    expect(records.size).toBe(0)
    vi.unstubAllGlobals()
  })
})
