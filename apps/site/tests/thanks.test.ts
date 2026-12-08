import { describe, expect, it } from 'vitest'
import { pickSponsor, thanksLine } from '../src/lib/thanks'

const s = (name: string) => ({ name, avatar: '', url: 'https://github.com/' + name })

describe('the homepage thanks', () => {
  it('picks nobody from an empty board', () => {
    expect(pickSponsor({ supporters: [], private: 3 })).toBeNull()
  })
  it('picks within the list, even at the edges of random', () => {
    const board = { supporters: [s('a'), s('b'), s('c')], private: 0 }
    expect(pickSponsor(board, () => 0)?.name).toBe('a')
    expect(pickSponsor(board, () => 0.5)?.name).toBe('b')
    expect(pickSponsor(board, () => 0.9999)?.name).toBe('c')
    expect(pickSponsor(board, () => 1)?.name).toBe('c')
  })
  it('counts public and private supporters together', () => {
    expect(thanksLine({ supporters: [s('a'), s('b')], private: 3 })).toBe('One of 5 supporters who keep Lithium free for everyone.')
    expect(thanksLine({ supporters: [s('a')], private: 0 })).toBe('Lithium’s first supporter, keeping it free for everyone.')
  })
})
