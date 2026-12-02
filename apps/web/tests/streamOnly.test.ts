import { describe, expect, it } from 'vitest'
import { inStreamingLibrary, type Library } from '../src/lib/libraries'

const library = (server: string, id: number, source: 'folders' | 'indexers') => ({ server, id, source }) as Library

describe('stream-only titles', () => {
  const list = [library('a', 1, 'folders'), library('a', 2, 'indexers'), library('b', 2, 'folders')]

  it('is a title of a streaming library, on its own server', () => {
    expect(inStreamingLibrary(list, 'a', { library_id: 2 })).toBe(true)
    expect(inStreamingLibrary(list, 'a', { library_id: 1 })).toBe(false)
    // The same library id on another server is another library.
    expect(inStreamingLibrary(list, 'b', { library_id: 2 })).toBe(false)
    expect(inStreamingLibrary(list, 'c', { library_id: 2 })).toBe(false)
  })
})
