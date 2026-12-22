import { describe, expect, it } from 'vitest'
import { holdArrow } from './control'
import { blurred, focusedIn, sidebarFocus } from './sidebarFocus'

describe('the sidebar focus', () => {
  it('follows the item focused, whatever order focus and blur come in', () => {
    const home = {}
    const favorites = {}
    focusedIn('above', home)
    // The next item takes the focus before the last one reports its blur: the blur changes nothing.
    focusedIn('playlists', favorites)
    blurred(home)
    expect(sidebarFocus.get()?.part).toBe('playlists')
    blurred(favorites)
    expect(sidebarFocus.get()).toBeNull()
  })

  it('a held Down in the sidebar jumps once, and again at its end (should the arrow have moved focus on)', () => {
    const start = holdArrow(null, 0, () => 'section', 1_000)
    expect(start.act).toBe('section')
    expect(holdArrow(start.hold, 0, () => 'section', 1_100).act).toBeUndefined()
    expect(holdArrow(start.hold, 1, () => null, 1_500).act).toBe('section')
  })
})
