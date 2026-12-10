import { interpret } from '@lithium/core'
import { describe, expect, it } from 'vitest'
import { clearMatch, dictated, nothingHere, parseVerb, verbFits } from './voiceCommand'

/** What the finder gets from spoken words: the verb and the title. */
const said = (words: string) => {
  const what = interpret(words)
  return what.kind === 'find' ? parseVerb(what.text) : what
}

describe('voice commands', () => {
  it('turns spoken words into a verb and a title, in English and French', () => {
    expect(said('play Daft Punk')).toEqual({ verb: 'play', rest: 'daft punk' })
    expect(said('joue la playlist Road trip')).toEqual({ verb: 'play', rest: 'road trip' })
    expect(said('mets Daft Punk en aléatoire')).toEqual({ verb: 'shuffle', rest: 'daft punk' })
    expect(said('pause')).toEqual({ kind: 'player', command: 'pause' })
    expect(said('Sintel')).toBeNull()
  })

  it('offers each verb on the titles this TV can do it with', () => {
    expect(verbFits('play', 'movie')).toBe(true)
    expect(verbFits('play', 'station')).toBe(true)
    expect(verbFits('play', 'mix')).toBe(true)
    expect(verbFits('start radio', 'album')).toBe(true)
    expect(verbFits('start radio', 'movie')).toBe(false)
    expect(verbFits('shuffle', 'album')).toBe(true)
    expect(verbFits('shuffle', 'movie')).toBe(false)
    expect(verbFits('queue', 'track')).toBe(true)
    expect(verbFits('queue', 'show')).toBe(false)
    expect(verbFits('download', 'movie')).toBe(false)
    expect(verbFits('start radio', 'artist')).toBe(true)
  })

  it('runs the one clear match, else lets the person choose', () => {
    const hits = [
      { title: 'Muse', kind: 'artist' },
      { title: 'Muse Live', kind: 'album' },
      { title: 'Amused', kind: 'movie' },
    ]
    // Three can play: the one named exactly.
    expect(clearMatch(hits, 'muse', 'play')).toBe(0)
    // Only albums and artists shuffle; both are named: Muse.
    expect(clearMatch(hits, 'muse', 'shuffle')).toBe(0)
    // Only music and videos queue: the artist and the album, neither named "mus".
    expect(clearMatch(hits, 'mus', 'queue')).toBeNull()
    expect(clearMatch([{ title: 'Amused', kind: 'movie' }], 'amus', 'watch')).toBe(0)
    // No verb: the title named exactly, accents and case aside.
    expect(clearMatch([{ title: 'Amélie', kind: 'movie' }], 'amelie', null)).toBe(0)
    expect(clearMatch(hits, 'mu', null)).toBeNull()
  })

  it('says what nothing here takes', () => {
    expect(nothingHere('favorite')).toBe('Nothing here to add to Favorites')
    expect(nothingHere('queue')).toBe('Nothing here to queue')
  })

  it('tells dictated words from typed ones', () => {
    expect(dictated('', 'play muse')).toBe(true)
    expect(dictated('pla', 'play')).toBe(false)
    expect(dictated('play', '')).toBe(false)
    expect(dictated('', '  ')).toBe(false)
  })
})
