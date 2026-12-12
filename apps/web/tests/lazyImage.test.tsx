import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const GET = vi.fn(async () => ({ data: new Blob(['x']), response: { ok: true } }))
vi.mock('@/lib/servers', () => ({ entry: () => ({ key: 'other', url: 'https://other.example', token: 't' }), api: () => ({ GET }) }))
const { ServerImg } = await import('@/lib/image')

/** An IntersectionObserver the test drives: `reach()` brings what it watches near the screen. */
let reach = () => {}
class FakeObserver {
  constructor(private callback: IntersectionObserverCallback) {}
  observe() {
    reach = () => this.callback([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver)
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
})
