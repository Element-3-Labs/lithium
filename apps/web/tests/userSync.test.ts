import { describe, expect, it } from 'vitest'
import { type Entry, toSend } from '../src/lib/userSync'

const entry = (key: string, changed_at: number, seq: number, value: unknown = changed_at): Entry => ({ key, value, changed_at, seq, deleted: false })
const keys = (entries: Entry[] | undefined) => (entries ?? []).map((e) => `${e.key}@${e.changed_at}`).sort()

describe('keeping every server up to date', () => {
  it('gives each server the newest entry per key it lacks or holds older', () => {
    const sends = toSend(
      {
        a: [entry('setting:audio_language', 5, 3), entry('state:tmdb-603', 9, 4)],
        b: [entry('setting:audio_language', 3, 7), entry('favorite:tmdb-603', 4, 8)],
        c: [],
      },
      {},
    )
    // A's language is newer than B's: B gets it, A doesn't get B's.
    expect(keys(sends.a)).toEqual(['favorite:tmdb-603@4'])
    expect(keys(sends.b)).toEqual(['setting:audio_language@5', 'state:tmdb-603@9'])
    expect(keys(sends.c)).toEqual(['favorite:tmdb-603@4', 'setting:audio_language@5', 'state:tmdb-603@9'])
  })

  it('sends nothing a server was already given', () => {
    const reads = { a: [entry('setting:advanced', 5, 3), entry('setting:sidebar', 6, 4)], b: [] }
    expect(keys(toSend(reads, { 'a>b': 3 }).b)).toEqual(['setting:sidebar@6'])
    expect(toSend(reads, { 'a>b': 4 }).b).toEqual([])
  })

  it('brings a server back after a year, and takes what it had newer', () => {
    const year = 365 * 24 * 3600 * 1000
    const now = 1_800_000_000_000
    // B was off for a year: it last got A's changes up to seq 40, and A got B's up to 9.
    const reads = {
      a: [entry('setting:equalizer', now - 1000, 50), entry('setting:audio_language', now - 2 * year, 12)],
      b: [entry('setting:spoken_language', now - year, 10), entry('setting:audio_language', now - year, 11)],
    }
    const sends = toSend(reads, { 'a>b': 40, 'b>a': 9 })
    expect(keys(sends.b)).toEqual([`setting:equalizer@${now - 1000}`])
    expect(keys(sends.a)).toEqual([`setting:audio_language@${now - year}`, `setting:spoken_language@${now - year}`])
  })

  it('keeps the first of equal stamps from different servers (servers keep their own on a tie)', () => {
    const sends = toSend({ a: [entry('setting:advanced', 5, 1, true)], b: [entry('setting:advanced', 5, 1, false)], c: [] }, {})
    expect(sends.a).toEqual([])
    expect(sends.b).toEqual([])
    expect(sends.c).toEqual([entry('setting:advanced', 5, 1, true)])
  })
})

describe('what Settings → Servers says', () => {
  it('says up to date after a round, else when it was last copied', async () => {
    const { dataText } = await import('../src/lib/userSync')
    const now = Date.parse('2026-12-08T12:00:00Z')
    expect(dataText('a', { copied: { a: now - 1000 }, current: { a: true } }, now)).toBe('Your data: up to date')
    expect(dataText('a', { copied: { a: now - 3 * 3600_000 }, current: {} }, now)).toBe('Your data: last copied 3 h ago')
    expect(dataText('b', { copied: {}, current: {} }, now)).toBe('Your data: not copied here yet')
  })
})
