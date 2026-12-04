import { afterEach, describe, expect, it, vi } from 'vitest'
import { isPageRead, leavePage, pageFetch } from '../src/lib/servers'

describe('a page’s reads', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('are the page-only reads, not what the sidebar, player or sync use', () => {
    for (const path of ['/api/v1/home', '/api/v1/items/presence', '/api/v1/libraries/12/items', '/api/v1/stats/activity', '/api/v1/search/everything'])
      expect(isPageRead(`http://s${path}?limit=50`), path).toBe(true)
    for (const path of ['/api/v1/libraries', '/api/v1/me', '/api/v1/items/12/progress', '/api/v1/household/config', '/api/v1/events'])
      expect(isPageRead(`http://s${path}`), path).toBe(false)
  })

  it('end with the page: a cancelled read never settles, others go on', async () => {
    vi.stubGlobal('fetch', (_input: RequestInfo, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        setTimeout(() => resolve(new Response('{}')), 50)
      }),
    )
    let settled = false
    void pageFetch('http://s/api/v1/home').then(
      () => (settled = true),
      () => (settled = true),
    )
    const other = pageFetch('http://s/api/v1/libraries')
    leavePage()
    expect((await other).ok).toBe(true)
    await new Promise((r) => setTimeout(r, 80))
    expect(settled).toBe(false)
    // The next page's reads aren't cancelled.
    expect((await pageFetch('http://s/api/v1/home')).ok).toBe(true)
  })
})
