import { describe, expect, it } from 'vitest'
import type { Library } from '@/lib/libraries'
import { moveTargets } from '@/lib/moveTitles'

const library = (id: number, kind: string, more: Partial<Library> = {}) =>
  ({ id, kind, name: `L${id}`, source: 'folders', folders: [`/media/${id}`], server: 'a', ...more }) as Library

describe('moveTargets', () => {
  const list = [library(1, 'movies'), library(2, 'movies'), library(3, 'shows'), library(4, 'movies', { source: 'indexers' }), library(5, 'movies', { server: 'b' }), library(6, 'music')]

  it('offers the same kind of folder library on the same server, not the one already holding them', () => {
    expect(moveTargets(list, 'a', [{ kind: 'movie', library_id: 1 }]).map((l) => l.id)).toEqual([2])
    expect(moveTargets(list, 'a', [{ kind: 'show', library_id: 3 }])).toEqual([])
    expect(moveTargets(list, 'a', [{ kind: 'album', library_id: 9 }]).map((l) => l.id)).toEqual([6])
  })

  it('keeps a library that holds only some of them', () => {
    const items = [
      { kind: 'movie', library_id: 1 },
      { kind: 'movie', library_id: 2 },
    ]
    expect(moveTargets(list, 'a', items).map((l) => l.id)).toEqual([1, 2])
  })

  it('offers nothing for mixed kinds, or kinds that do not move', () => {
    expect(moveTargets(list, 'a', [{ kind: 'movie', library_id: 1 }, { kind: 'show', library_id: 3 }])).toEqual([])
    expect(moveTargets(list, 'a', [{ kind: 'episode', library_id: 3 }])).toEqual([])
    expect(moveTargets(list, 'a', [])).toEqual([])
  })
})
