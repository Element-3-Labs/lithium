import { describe, expect, it } from 'vitest'
import { Baby, Film, Music, Popcorn } from 'lucide-react'
import { libraryIcon, LIBRARY_ICONS } from '../src/lib/libraryIcons'

describe('libraryIcon', () => {
  it('is the icon chosen, else the kind’s', () => {
    expect(libraryIcon({ kind: 'movies', icon: 'popcorn' })).toBe(Popcorn)
    expect(libraryIcon({ kind: 'shows', icon: 'baby' })).toBe(Baby)
    expect(libraryIcon({ kind: 'movies', icon: null })).toBe(Film)
    expect(libraryIcon({ kind: 'music' })).toBe(Music)
  })
  it('falls back to the kind’s for a name this app doesn’t know', () => {
    expect(libraryIcon({ kind: 'movies', icon: 'from-a-newer-app' })).toBe(Film)
  })
  it('only has names the server accepts, each once', () => {
    const names = LIBRARY_ICONS.map((i) => i.name)
    expect(new Set(names).size).toBe(names.length)
    for (const name of names) expect(name).toMatch(/^[a-z0-9-]{1,40}$/)
  })
})
