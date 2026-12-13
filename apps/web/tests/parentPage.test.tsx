import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { goBack, keptPages, parentOf, useParentPage } from '../src/lib/parentPage'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** Mounts a page that says where it goes up to; `unmount` takes it away. */
function page(path: string, parent: string, also?: string[]) {
  function Page() {
    useParentPage(path, parent, also)
    return null
  }
  const root = createRoot(document.createElement('div'))
  act(() => root.render(<Page />))
  return { unmount: () => act(() => root.unmount()) }
}

describe('goBack', () => {
  afterEach(() => {
    keptPages.pages = []
    vi.restoreAllMocks()
  })

  it('replaces the page with the one above when that one isn’t kept', () => {
    const navigate = vi.fn()
    goBack('/libraries/s/3', navigate)
    expect(navigate).toHaveBeenCalledWith('/', expect.objectContaining({ replace: true, state: { up: true } }))
  })

  it('does nothing on Home', () => {
    const navigate = vi.fn()
    goBack('/', navigate)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('goes back through history to the page above when it is kept, however deep', () => {
    history.replaceState({ idx: 3 }, '')
    const go = vi.spyOn(history, 'go').mockImplementation(() => {})
    keptPages.pages = [
      { path: '/', idx: 0 },
      { path: '/search', idx: 2 },
    ]
    const navigate = vi.fn()
    goBack('/libraries/s/3', navigate)
    expect(go).toHaveBeenCalledWith(-3)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('follows what a title page says, and finds its parent kept under another address', () => {
    history.replaceState({ idx: 2 }, '')
    const go = vi.spyOn(history, 'go').mockImplementation(() => {})
    // The artist, opened from a tile at its merged address, says it's also its server's item 5.
    const artist = page('/title/mbid-x', '/libraries/s/3', ['/title/s-s-5'])
    const album = page('/title/s-s-9', '/title/s-s-5')
    expect(parentOf('/title/s-s-9')).toBe('/title/s-s-5')
    keptPages.pages = [{ path: '/title/mbid-x', idx: 1 }]
    goBack('/title/s-s-9', vi.fn())
    expect(go).toHaveBeenCalledWith(-1)
    // The album gone, the artist (kept) still knows its parent.
    album.unmount()
    expect(parentOf('/title/mbid-x')).toBe('/libraries/s/3')
    artist.unmount()
    expect(parentOf('/title/mbid-x')).toBe('/')
  })
})
