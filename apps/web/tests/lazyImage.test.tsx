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
    // Four hundred more, fifty at a time, each shown and let go of.
    let reaches: (() => void)[] = []
    vi.stubGlobal(
      'IntersectionObserver',
      class extends FakeObserver {
        observe() {
          super.observe()
          reaches.push(reach)
        }
      },
    )
    for (let from = 100; from < 500; from += 50) {
      reaches = []
      const others = document.createElement('div')
      const root = createRoot(others)
      act(() => root.render(Array.from({ length: 50 }, (_, i) => <ServerImg key={i} server="other" src={`/api/v1/items/${from + i}/poster`} width={160} alt="" />)))
      const near = reaches
      await act(async () => near.forEach((tell) => tell()))
      expect(others.querySelectorAll('img')).toHaveLength(50)
      act(() => root.unmount())
    }
    expect(revoked.length).toBeGreaterThan(0)
    expect(revoked).not.toContain(shown)
  })
})

describe('ServerImg with a ThumbHash', () => {
  const HASH = '3OcRJYB4d3h_iIeHeEh3eIhw-j2w'
  const render = async (id: number, hash = HASH) => {
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    const box = document.createElement('div')
    act(() => createRoot(box).render(<ServerImg server="other" src={`/api/v1/items/${id}/images/poster?v=1&h=${hash}`} width={160} alt="" />))
    return box
  }
  const frame = () => new Promise<void>((ok) => requestAnimationFrame(() => ok()))
  const blur = (box: HTMLElement) => (box.firstElementChild as HTMLElement | null)?.style.backgroundImage

  it('shows the blur while the picture is fetched and loads, then the picture alone', async () => {
    let answer = (_: unknown) => {}
    GET.mockImplementationOnce(() => new Promise((ok) => (answer = ok as typeof answer)))
    const box = await render(901)
    // Far from the screen: not worked out.
    expect(blur(box)).toBe('')
    await act(async () => reach())
    await act(frame)
    expect(box.querySelector('img')).toBeNull()
    expect(blur(box)).toContain('data:image/png')
    // The hash isn't part of what's asked: the picture keeps its address in the caches.
    expect((GET.mock.calls as unknown[][])[0]![0]).toBe('/api/v1/items/901/images/poster?v=1&width=160')
    await act(async () => answer({ data: new Blob(['x']), response: { ok: true } }))
    const img = box.querySelector('img')!
    expect(blur(box)).toContain('data:image/png')
    await act(async () => void img.dispatchEvent(new Event('load')))
    expect(blur(box)).toBe('')
  })

  it('makes no blur for a picture that is there first', async () => {
    const box = await render(903, '1QcSHQRnh493V4dIh4eXh1h4kJUI')
    await act(async () => reach())
    await act(async () => void box.querySelector('img')!.dispatchEvent(new Event('load')))
    await act(frame)
    expect(blur(box)).toBe('')
  })

  it('goes when the picture can’t be had', async () => {
    GET.mockImplementationOnce(async () => ({ data: new Blob(), response: { ok: false } }))
    const box = await render(902)
    await act(async () => reach())
    expect(box.childElementCount).toBe(0)
  })
})
