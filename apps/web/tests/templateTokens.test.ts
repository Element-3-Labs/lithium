import { describe, expect, it } from 'vitest'
import { matchingTokens, tokenAt } from '../src/lib/templateTokens'

describe('the template token picker', () => {
  it('opens after an unclosed {, with what follows it', () => {
    expect(tokenAt('{artist.name}/{tra', 18)).toEqual({ start: 14, query: 'tra' })
    expect(tokenAt('{', 1)).toEqual({ start: 0, query: '' })
    expect(tokenAt('{artist.name}/', 14)).toBeNull()
    expect(tokenAt('Music {a b', 10)).toBeNull()
    expect(tokenAt('no token', 8)).toBeNull()
  })
  it('lists the tokens starting with the text first, then those containing it', () => {
    const tokens = ['artist.name', 'album.title', 'track.number', 'track.title']
    expect(matchingTokens(tokens, 'tra')).toEqual(['track.number', 'track.title'])
    expect(matchingTokens(tokens, 'title')).toEqual(['album.title', 'track.title'])
    expect(matchingTokens(tokens, 'track.number:3')).toEqual(['track.number'])
    expect(matchingTokens(tokens, '')).toEqual(tokens)
  })
})
