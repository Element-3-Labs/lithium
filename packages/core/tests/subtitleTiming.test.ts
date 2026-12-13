import { describe, expect, it } from 'vitest'
import { offsetLabel, syncNotice, trackName } from '../src/subtitleTiming'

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
