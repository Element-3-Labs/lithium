import { describe, expect, it } from 'vitest'
import type { Queue } from '../src/queue'
import { pathStart } from '../src/sonic'

const playing = (server: string, id: number, kind = 'track') => ({ items: [{ key: 'k', server, item: { id, kind } }], index: 0 }) as unknown as Queue

describe('pathStart', () => {
  it('starts from the song playing on the same server', () => {
    expect(pathStart(playing('a', 1), 'a', 2)).toEqual({ from: 1 })
  })
  it('asks for a song when nothing or a video plays', () => {
    expect(pathStart(null, 'a', 2)).toHaveProperty('problem')
    expect(pathStart(playing('a', 1, 'video'), 'a', 2)).toHaveProperty('problem')
  })
  it('refuses another server and the same song', () => {
    expect(pathStart(playing('b', 1), 'a', 2)).toHaveProperty('problem')
    expect(pathStart(playing('a', 2), 'a', 2)).toHaveProperty('problem')
  })
})
