import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const GET = vi.fn(async () => ({ data: new Blob(['x']), response: { ok: true } }))
vi.mock('@/lib/servers', () => ({ entry: () => ({ key: 'other', url: 'https://other.example', token: 't' }), api: () => ({ GET }) }))
const { ServerImg } = await import('@/lib/image')

/** An IntersectionObserver the test drives: `reach()` brings what it last watched near the screen, `leave()` far from it. */
let reach = () => {}
let leave = () => {}
class FakeObserver {
  constructor(private callback: IntersectionObserverCallback) {}
  observe() {
    const tell = (isIntersecting: boolean) => this.callback([{ isIntersecting, boundingClientRect: { width: 160, height: 240 } } as IntersectionObserverEntry], this as unknown as IntersectionObserver)
    reach = () => tell(true)
    leave = () => tell(false)
  }
  disconnect() {}
}

afterEach(() => {
  GET.mockClear()
  vi.unstubAllGlobals()
})

describe('ServerImg from a token server', () => {
  it('fetches its picture only once it comes near the screen', async () => {
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    const box = document.createElement('div')
    act(() => createRoot(box).render(<ServerImg server="other" src="/api/v1/items/1/poster" width={160} alt="" />))
    expect(GET).not.toHaveBeenCalled()
    expect(box.querySelector('span')).not.toBeNull()
    await act(async () => reach())
    expect(GET).toHaveBeenCalledOnce()
    expect(box.querySelector('img')?.getAttribute('loading')).toBe('lazy')
  })

  it('lets go of its picture far from the screen, keeping its box, and shows it again near it', async () => {
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    const box = document.createElement('div')
    act(() => createRoot(box).render(<ServerImg server="other" src="/api/v1/items/2/poster" width={160} alt="" />))
    await act(async () => reach())
    expect(box.querySelector('img')).not.toBeNull()
    await act(async () => leave())
    expect(box.querySelector('img')).toBeNull()
    const held = box.querySelector('span')
    expect([held?.style.width, held?.style.height]).toEqual(['160px', '240px'])
    await act(async () => reach())
    expect(box.querySelector('img')).not.toBeNull()
    // Back from the cache: not fetched again.
    expect(GET).toHaveBeenCalledOnce()
  })

  it('keeps a shown picture’s URL while hundreds of others come and go', async () => {
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    const revoked: string[] = []
    let n = 0
    URL.createObjectURL = () => `blob:${++n}`
    URL.revokeObjectURL = (url: string) => void revoked.push(url)
    const box = document.createElement('div')
    act(() => createRoot(box).render(<ServerImg server="other" src="/api/v1/items/3/poster" width={160} alt="" />))
    await act(async () => reach())
    await act(async () => {})
    const shown = box.querySelector('img')?.getAttribute('src')
    expect(shown).toMatch(/^blob:/)
    // Four hundred more, each shown and let go of.
    for (let i = 0; i < 400; i++) {
      const other = document.createElement('div')
      const root = createRoot(other)
      act(() => root.render(<ServerImg server="other" src={`/api/v1/items/${100 + i}/poster`} width={160} alt="" />))
      await act(async () => reach())
      act(() => root.unmount())
    }
    expect(revoked.length).toBeGreaterThan(0)
    expect(revoked).not.toContain(shown)
  })
})
