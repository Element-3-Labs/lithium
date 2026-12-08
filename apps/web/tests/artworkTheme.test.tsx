import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { useArtworkTheme } from '@/hooks/useArtworkTheme'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const palette = (background: string) => ({ background, accent: `${background}-accent`, text: '#fff' })
const shown = () => document.documentElement.style.getPropertyValue('--art-bg')

function Themed({ colors }: { colors: string }) {
  useArtworkTheme(palette(colors))
  return null
}

/** Mounts a component that wants `colors`; the returned function unmounts it. */
function mount(colors: string) {
  const root: Root = createRoot(document.createElement('div'))
  act(() => root.render(<Themed colors={colors} />))
  return () => act(() => root.unmount())
}

describe('useArtworkTheme', () => {
  afterEach(() => document.documentElement.removeAttribute('style'))

  it('shows the newest palette, and the default once all are gone', () => {
    const page = mount('red')
    const player = mount('blue')
    expect(shown()).toBe('blue')
    player()
    expect(shown()).toBe('red')
    page()
    expect(shown()).toBe('')
  })

  it('never brings back the colours of something closed before it (closed out of order)', () => {
    const hover = mount('blue') // a hovered album tints the page
    const player = mount('green') // a track starts while it's tinted
    hover() // the pointer leaves the album
    expect(shown()).toBe('green')
    player() // the player is closed
    expect(shown()).toBe('')
  })
})
