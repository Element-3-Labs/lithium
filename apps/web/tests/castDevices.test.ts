import { afterEach, describe, expect, it } from 'vitest'
import { airPlaySupported, castMedia, googleCastState, googleCastSupported } from '../src/lib/castDevices'

const session = (method: 'direct' | 'transcode', start = 0) =>
  ({
    session_id: 'abc',
    method,
    url: `http://10.0.0.5:8096/api/v1/playback/abc/${method === 'direct' ? 'file' : 'index.m3u8'}`,
    start,
    duration: 600,
    reasons: [],
    audio_stream: 1,
    audio_tracks: [{ index: 1, name: 'AAC stereo', language: 'eng', title: null, default: true }],
    subtitle_tracks: [
      { index: 3, language: 'eng', title: null, forced: false, default: false, image: false, url: 'http://10.0.0.5:8096/api/v1/playback/abc/subtitles/3.vtt', external: false },
      { index: 4, language: 'fre', title: null, forced: false, default: false, image: true, url: null, external: false },
    ],
  }) as never

/** Just what `castMedia` builds with, from Google's SDK. */
function fakeSdk() {
  class Bag {
    constructor(...args: unknown[]) {
      Object.assign(this, { args })
    }
  }
  window.chrome = {
    cast: {
      Image: Bag,
      media: {
        MediaInfo: Bag,
        GenericMediaMetadata: Bag,
        Track: Bag,
        LoadRequest: Bag,
        TrackType: { TEXT: 'TEXT' },
        TextTrackType: { SUBTITLES: 'SUBTITLES' },
        HlsSegmentFormat: { FMP4: 'fmp4' },
        HlsVideoSegmentFormat: { FMP4: 'fmp4' },
      },
    },
  }
}

afterEach(() => {
  delete window.chrome
})

describe('Google Cast', () => {
  it('loads a direct file at the start, with its poster and text subtitles only', () => {
    fakeSdk()
    const request = castMedia(session('direct'), { id: 7, kind: 'movie', title: 'Heat' }, 750) as never as { args: [any]; currentTime: number }
    const media = request.args[0]
    expect(media.args).toEqual([expect.stringMatching(/\/file$/), 'video/mp4'])
    expect(media.hlsSegmentFormat).toBeUndefined()
    expect(media.metadata.title).toBe('Heat')
    expect(media.metadata.images[0].args[0]).toBe('http://10.0.0.5:8096/api/v1/playback/abc/poster.jpg')
    expect(media.tracks.map((t: any) => t.args[0])).toEqual([3])
    expect(request.currentTime).toBe(750)
  })

  it('loads a conversion as fMP4 HLS from its own start', () => {
    fakeSdk()
    const request = castMedia(session('transcode', 750), { id: 7, kind: 'movie', title: 'Heat' }, 750) as never as { args: [any]; currentTime: number }
    expect(request.args[0].args[1]).toBe('application/x-mpegURL')
    expect(request.args[0].hlsSegmentFormat).toBe('fmp4')
    expect(request.currentTime).toBe(0)
  })

  it('reports positions in the file, whatever the session’s start', () => {
    const state = googleCastState({ currentTime: 30, duration: 0, isPaused: true, volumeLevel: 0.5 }, session('transcode', 750), 3, 1)
    expect(state).toMatchObject({ position: 780, duration: 600, paused: true, volume: 0.5, subtitle_stream: 3, audio_stream: 1 })
    expect(state.subtitle_tracks?.map((t) => t.index)).toEqual([3])
  })

  it('is offered in Chrome on a computer only', () => {
    window.chrome = {}
    const agent = Object.getOwnPropertyDescriptor(navigator, 'userAgent')
    const as = (ua: string) => Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true })
    as('Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/140.0 Safari/537.36')
    expect(googleCastSupported()).toBe(true)
    as('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36')
    expect(googleCastSupported()).toBe(false)
    as('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0')
    expect(googleCastSupported()).toBe(false)
    if (agent) Object.defineProperty(navigator, 'userAgent', agent)
    else delete (navigator as { userAgent?: string }).userAgent
  })
})

describe('AirPlay', () => {
  it('is offered where WebKit has it', () => {
    expect(airPlaySupported()).toBe(false)
    ;(window as { WebKitPlaybackTargetAvailabilityEvent?: unknown }).WebKitPlaybackTargetAvailabilityEvent = class {}
    expect(airPlaySupported()).toBe(true)
    delete (window as { WebKitPlaybackTargetAvailabilityEvent?: unknown }).WebKitPlaybackTargetAvailabilityEvent
  })
})
