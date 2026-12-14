import type { Schemas } from '@lithium/api-client'
import { describe, expect, it } from 'vitest'
import { cueAt, framePath, hideAfter, isSubtitleSize, nudge, parseVtt, skipAt, skipLabel, skipTally, streamInfoRows, subtitleLabel, trackLabel, versionLabel } from '../src/player'

describe('version label', () => {
  it('names resolution, HDR and size', () => {
    expect(versionLabel({ width: 3840, height: 1600, hdr: 'HDR10' }, 13_207_024_435)).toBe('4K · HDR · 12 GB')
    expect(versionLabel({ width: 1920, height: 800, hdr: null }, undefined)).toBe('1080p')
    expect(versionLabel({ width: 1280, height: 720 }, undefined)).toBe('720p')
    expect(versionLabel({ width: 720, height: 576 }, undefined)).toBe('576p')
    expect(versionLabel(undefined, undefined)).toBe('')
  })
})

describe('player rules', () => {
  it('hides the controls after 3 s playing, 5 s paused', () => {
    expect(hideAfter(false)).toBe(3000)
    expect(hideAfter(true)).toBe(5000)
  })
  it('moves the scrubber within the file', () => {
    expect(nudge(100, 30, 600)).toBe(130)
    expect(nudge(5, -10, 600)).toBe(0)
    expect(nudge(590, 30, 600)).toBe(600)
  })
  it('names tracks by language, not by code', () => {
    expect(trackLabel({ language: 'fre', title: null }, 'Track 1')).toBe('French')
    expect(trackLabel({ language: 'eng', title: 'Commentary' }, 'Track 1')).toBe('English · Commentary')
    expect(trackLabel({ language: 'und' }, 'Track 2')).toBe('Track 2')
    expect(subtitleLabel({ index: 3, language: 'ger', title: 'de.srt', external: true })).toBe('German')
    expect(subtitleLabel({ index: 4, language: null, title: null, external: false })).toBe('Track 4')
  })
  it('knows the subtitle sizes', () => {
    expect(isSubtitleSize('large')).toBe(true)
    expect(isSubtitleSize('huge')).toBe(false)
  })
  it('offers to skip the intro, then the credits unless Up next shows', () => {
    const markers = { intro: { start: 30, end: 90 }, credits: { start: 1200 } }
    expect(skipAt(10, markers, false)).toBeNull()
    expect(skipAt(45, markers, false)).toEqual({ label: 'Skip intro', to: 90 })
    expect(skipAt(1250, markers, false)).toEqual({ label: 'Skip credits', to: 'next' })
    expect(skipAt(1250, markers, true)).toBeNull()
    expect(skipAt(45, undefined, false)).toBeNull()
  })
})

describe('stream info', () => {
  it('lists how it plays and the file, without empty lines', () => {
    const session = { method: 'transcode', reasons: ['The TV can’t play DTS.'], audio_stream: 2 } as Schemas['PlaybackSession']
    const info = {
      container: 'mkv',
      bitrate: 12_400_000,
      video: [{ codec: 'hevc', width: 3840, height: 2160, hdr: 'HDR10' }],
      audio: [
        { index: 1, codec: 'dts', channels: 6, language: 'eng' },
        { index: 2, codec: 'aac', channels: 2, language: 'fre' },
      ],
      subtitles: [],
    } as unknown as Schemas['MediaInfo']
    expect(streamInfoRows(session, info, { quality: 'Original', server: 'Den', size: 4_000_000_000 })).toEqual([
      ['Playback', 'Converting'],
      ['Why', 'The TV can’t play DTS.'],
      ['Quality', 'Original'],
      ['Server', 'Den'],
      ['Container', 'MKV'],
      ['Video', 'HEVC · 3840×2160 · 4K'],
      ['HDR', 'HDR10'],
      ['Audio', 'AAC · Stereo · French'],
      ['Bitrate', '12.4 Mb/s'],
      ['Size', '3.7 GB'],
    ])
    expect(streamInfoRows(null, null, { quality: '8 Mb/s' })).toEqual([['Quality', '8 Mb/s']])
  })
})

describe('subtitles', () => {
  const vtt = `WEBVTT

1
00:00:01.000 --> 00:00:03.500 line:90%
<i>Hello</i> &amp; welcome

00:00:03.000 --> 00:00:05.000
Second
line

00:01:02,250 --> 00:01:04,000
SRT style`
  it('reads cues, without tags', () => {
    expect(parseVtt(vtt)).toEqual([
      { start: 1, end: 3.5, text: 'Hello & welcome' },
      { start: 3, end: 5, text: 'Second\nline' },
      { start: 62.25, end: 64, text: 'SRT style' },
    ])
  })
  it('shows what plays at a time', () => {
    const cues = parseVtt(vtt)
    expect(cueAt(cues, 0.5)).toBe('')
    expect(cueAt(cues, 2)).toBe('Hello & welcome')
    expect(cueAt(cues, 3.2)).toBe('Hello & welcome\nSecond\nline')
    expect(cueAt(cues, 63)).toBe('SRT style')
  })
})

describe('skip tally', () => {
  it('adds up skips in the same direction within 800 ms, from the last target', () => {
    const one = skipTally(null, 30, 100, 600, 0)
    expect(one).toEqual({ total: 30, target: 130, until: 800 })
    const two = skipTally(one, 30, 101, 600, 500)
    expect(two).toEqual({ total: 60, target: 160, until: 1300 })
  })
  it('starts a new total the other way, from where the last one landed', () => {
    const ahead = skipTally(null, 30, 100, 600, 0)
    expect(skipTally(ahead, -10, 100, 600, 300)).toEqual({ total: -10, target: 120, until: 1100 })
  })
  it('starts again from the position once 800 ms passed', () => {
    const ahead = skipTally(null, 30, 100, 600, 0)
    expect(skipTally(ahead, 30, 130, 600, 800)).toEqual({ total: 30, target: 160, until: 1600 })
  })
  it('lands within the file, and anywhere ahead while its length is unknown', () => {
    expect(skipTally(null, -10, 4, 600, 0).target).toBe(0)
    expect(skipTally(null, 30, 590, 600, 0).target).toBe(600)
    expect(skipTally(null, 30, 590, 0, 0).target).toBe(620)
  })
  it('reads −10 s and +30 s', () => {
    expect(skipLabel(-10)).toBe('−10 s')
    expect(skipLabel(60)).toBe('+60 s')
  })
})

describe('seek preview frame', () => {
  it('snaps the time down to 10 s', () => {
    expect(framePath(7, 0, 600)).toBe('/api/v1/files/7/frame?t=0')
    expect(framePath(7, 754.6, 600 * 2)).toBe('/api/v1/files/7/frame?t=750')
    expect(framePath(7, 759.9, 1200)).toBe('/api/v1/files/7/frame?t=750')
  })
  it('stays within the file', () => {
    expect(framePath(7, -5, 600)).toBe('/api/v1/files/7/frame?t=0')
    // A 2:05 file: 120 s is the last 10 s mark before its end, and its very end too.
    expect(framePath(7, 125, 125)).toBe('/api/v1/files/7/frame?t=120')
    expect(framePath(7, 999, 125)).toBe('/api/v1/files/7/frame?t=120')
    // Exactly on a mark at the end: the one before, the end has no picture.
    expect(framePath(7, 130, 130)).toBe('/api/v1/files/7/frame?t=120')
    // Shorter than a step, or unknown: the start.
    expect(framePath(7, 4, 8)).toBe('/api/v1/files/7/frame?t=0')
    expect(framePath(7, 40, 0)).toBe('/api/v1/files/7/frame?t=0')
  })
})
