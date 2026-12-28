import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadSubtitle, offsetLabel, syncNotice, trackName } from '../src/subtitleTiming'

describe('subtitle timing', () => {
  it('names a track by its URL and labels offsets', () => {
    expect(trackName('/api/v1/playback/abc/subtitles/x0.vtt?v=2')).toBe('x0')
    expect(trackName('/api/v1/playback/abc/subtitles/3.vtt')).toBe('3')
    expect([offsetLabel(1300), offsetLabel(-400), offsetLabel(0)]).toEqual(['+1.3 s', '−0.4 s', '0.0 s'])
  })

  it('says a sync is running, then how it went', () => {
    expect(syncNotice(true, null)).toBe('Syncing subtitles to the voices…')
    expect(syncNotice(false, { source: 'synced', offset_ms: 2400 })).toBe('Subtitles synced to the voices (+2.4 s)')
    expect(syncNotice(false, { source: 'unmatched', offset_ms: 0 })).toBe('Couldn’t match the subtitles to the voices')
    expect(syncNotice(false, null)).toBeNull()
  })
})

describe('loading a subtitle', () => {
  afterEach(() => vi.unstubAllGlobals())
  const answers = (...list: Response[]) => {
    const asked = vi.fn(async (_url: string, _init?: RequestInit) => list.shift()!)
    vi.stubGlobal('fetch', asked)
    return asked
  }

  it('shows the cues around the position, then all of them', async () => {
    const asked = answers(new Response('part', { headers: { 'x-lithium-partial': '1' } }), new Response('all'))
    const shown: string[] = []
    await loadSubtitle('http://s/3.vtt?v=2', 90.7, new AbortController().signal, (t) => shown.push(t))
    expect(shown).toEqual(['part', 'all'])
    expect(asked.mock.calls.map(([url]) => url)).toEqual(['http://s/3.vtt?v=2&at=90', 'http://s/3.vtt?v=2'])
  })

  it('asks once for a track the server has, and shows nothing of a refused one', async () => {
    const shown: string[] = []
    const asked = answers(new Response('all'))
    await loadSubtitle('http://s/3.vtt', 0, new AbortController().signal, (t) => shown.push(t))
    expect(asked).toHaveBeenCalledTimes(1)
    answers(new Response('no', { status: 404 }))
    await loadSubtitle('http://s/3.vtt', 0, new AbortController().signal, (t) => shown.push(t))
    expect(shown).toEqual(['all'])
  })

  it('shows nothing once stopped', async () => {
    const abort = new AbortController()
    answers(new Response('all'))
    abort.abort()
    const show = vi.fn()
    await loadSubtitle('http://s/3.vtt', 0, abort.signal, show)
    expect(show).not.toHaveBeenCalled()
  })
})
