import { describe, expect, it } from 'vitest'
import { tabOf } from '@/components/TabBar'
import { isPhone } from '@/lib/phone'

describe('phone tab bar', () => {
  const music = (path: string) => path.startsWith('/libraries/a/2')
  it('marks the tab a page belongs to', () => {
    expect(tabOf('/', music)).toBe('home')
    expect(tabOf('/search', music)).toBe('search')
    expect(tabOf('/playlists/a/5', music)).toBe('music')
    expect(tabOf('/libraries/a/2', music)).toBe('music')
    expect(tabOf('/libraries/a/1', music)).toBe('video')
    expect(tabOf('/discover/trending', music)).toBe('video')
    expect(tabOf('/settings/playback', music)).toBe('you')
    expect(tabOf('/server/abc/downloads', music)).toBe('you')
    expect(tabOf('/title/s-a-9', music)).toBeNull()
    // A prefix of another path isn't that path.
    expect(tabOf('/searching', music)).toBeNull()
  })

  it('is never on in TV mode', () => {
    const query = (matches: boolean) => () => ({ matches, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList
    const real = window.matchMedia
    window.matchMedia = query(true)
    try {
      expect(isPhone()).toBe(true)
      document.documentElement.classList.add('tv')
      expect(isPhone()).toBe(false)
    } finally {
      document.documentElement.classList.remove('tv')
      window.matchMedia = real
    }
  })
})
