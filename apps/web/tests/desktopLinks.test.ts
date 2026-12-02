import { describe, expect, it } from 'vitest'
import { externalLink } from '../src/lib/desktop'

describe('externalLink', () => {
  const app = 'tauri://localhost'
  it('sends links to other sites to the browser', () => {
    expect(externalLink('https://www.themoviedb.org/settings/api', app)).toBe('https://www.themoviedb.org/settings/api')
    expect(externalLink('http://192.168.1.5:8730/join/abc', app)).toBe('http://192.168.1.5:8730/join/abc')
  })
  it("keeps the app's own pages and anything that isn't a web address", () => {
    expect(externalLink('/title/tmdb-603', app)).toBeNull()
    expect(externalLink('mailto:a@b.c', app)).toBeNull()
    expect(externalLink('javascript:alert(1)', app)).toBeNull()
    expect(externalLink('/settings', 'http://localhost:5173')).toBeNull()
  })
})
