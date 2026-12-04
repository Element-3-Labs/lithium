import { describe, expect, it, vi } from 'vitest'

const queued: [string, unknown][] = []
vi.mock('../src/lib/offline/db', () => ({ all: async () => [], put: async (key: string, value: unknown) => void queued.push([key, value]), remove: async () => {} }))
const { mirrorProgress } = await import('../src/lib/offline/progress')
const { putServer } = await import('../src/lib/servers')

describe('one play, every copy', () => {
  it('saves the progress on the other copies, and keeps the unreachable ones for later', async () => {
    putServer({ key: 'a', url: 'http://a', name: 'A', token: 'lit_a', user: null })
    putServer({ key: 'b', url: 'http://b', name: 'B', token: 'lit_b', user: null })
    const sent: string[] = []
    vi.stubGlobal('fetch', async (request: Request) => {
      if (request.url.startsWith('http://b')) throw new TypeError('offline')
      sent.push(`${request.method} ${request.url}`)
      return new Response('{}')
    })
    const copies = [{ server: 'a', item: { id: 1 } }, { server: 'a', item: { id: 2 } }, { server: 'b', item: { id: 9 } }]
    mirrorProgress(copies, 'a', 1, { position: 600, duration: 1200 })
    await new Promise((r) => setTimeout(r, 20))
    expect(sent).toEqual(['PUT http://a/api/v1/items/2/progress'])
    expect(queued.map(([key]) => key)).toEqual([expect.stringMatching(/^progress b 9 /)])

    // An episode the player moved on to by itself: not one of these copies, nothing mirrored.
    sent.length = 0
    mirrorProgress(copies, 'a', 5, { position: 10, duration: 1200 })
    await new Promise((r) => setTimeout(r, 20))
    expect(sent).toEqual([])
    vi.unstubAllGlobals()
  })
})
