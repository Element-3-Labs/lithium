import { describe, expect, it, vi } from 'vitest'
import { nextStep, setupSteps } from '../src/setup'
import { formatBytes, formatDateTime, formatDuration, plural, timeAgo } from '../src/format'

import { problemMessage } from '../src/api'

describe('problemMessage', () => {
  it('prefers detail, then title', () => {
    expect(problemMessage(400, { title: 'Bad Request', detail: 'password must be 8 to 1024 characters' })).toBe(
      'Password must be 8 to 1024 characters.',
    )
    expect(problemMessage(404, { title: 'Not Found', status: 404 })).toBe('Not Found.')
  })
  it('handles plain text and unreachable servers', () => {
    expect(problemMessage(422, 'Failed to deserialize')).toBe('Failed to deserialize.')
    expect(problemMessage(0, null)).toBe('The server could not be reached.')
    expect(problemMessage(500, undefined)).toBe('Something went wrong (500).')
  })
})

describe('setup checklist', () => {
  it('names the first missing step', () => {
    const none = { libraries: 0, tmdbKeySet: false, profiles: 0, servers: 0, devices: 1, outside: false, downloads: false, plex: false, equalizer: false }
    const next = (state: Partial<typeof none>) => nextStep(setupSteps({ ...none, ...state }))?.id
    expect(next({})).toBe('library')
    expect(next({ libraries: 2 })).toBe('tmdb')
    expect(next({ libraries: 2, tmdbKeySet: true })).toBe('profiles')
    expect(next({ libraries: 2, tmdbKeySet: true, profiles: 2, servers: 1 })).toBe('servers')
    expect(next({ libraries: 2, tmdbKeySet: true, profiles: 2, servers: 2 })).toBe('devices')
    expect(next({ libraries: 2, tmdbKeySet: true, profiles: 2, servers: 2, devices: 3, outside: true })).toBe('downloads')
    expect(next({ libraries: 2, tmdbKeySet: true, profiles: 2, servers: 2, devices: 3, outside: true, downloads: true, plex: true })).toBe('equalizer')
    expect(next({ libraries: 2, tmdbKeySet: true, profiles: 2, servers: 2, devices: 3, outside: true, downloads: true, plex: true, equalizer: true })).toBeUndefined()
  })
})

describe('format', () => {
  it('formats sizes, counts, durations and ages', () => {
    expect(formatBytes(2.1 * 1024 ** 4)).toBe('2.1 TB')
    expect(formatBytes(640 * 1024 ** 2)).toBe('640 MB')
    expect(plural(1, 'movie')).toBe('1 movie')
    expect(plural(1204, 'movie')).toBe('1,204 movies')
    expect(plural(2, 'library', 'libraries')).toBe('2 libraries')
    expect(formatDuration(3725)).toBe('1:02:05')
    expect(formatDuration(247)).toBe('4:07')
    const now = Date.parse('2026-11-29T12:00:00Z')
    expect(timeAgo('2026-11-29T11:56:00Z', now)).toBe('4 min ago')
    expect(timeAgo('2026-11-27T12:00:00Z', now)).toBe('2 days ago')
    expect(timeAgo(null, now)).toBe('never')
    // In this device's time zone, and the person's language.
    const evening = new Date(2026, 11, 22, 18, 42).toISOString()
    expect(formatDateTime(evening, 'en-GB')).toBe('22 Dec 2026, 18:42')
    expect(formatDateTime(evening, 'en-US')).toBe('Dec 22, 2026, 06:42 PM')
  })
})

import { detectCapabilities, languageName } from '../src/playback'

describe('detectCapabilities', () => {
  // Chrome on a Mac: HEVC via hardware, FLAC/Opus in MP4 through MSE, no Dolby, no MKV.
  const chrome = {
    canPlayType: (type: string) => (/x-matroska|ac-3|ec-3|alac/.test(type) ? '' : 'probably'),
    isTypeSupported: (type: string) => !/ac-3|ec-3|alac/.test(type),
  }

  it('reports what Chrome plays', () => {
    const caps = detectCapabilities(chrome, { hdr: true, channels: 6, nativeHls: false, mse: true })
    expect(caps.audio_codecs).toEqual(['aac', 'mp3', 'opus', 'flac'])
    expect(caps.video_codecs).toContain('hevc')
    expect(caps).toMatchObject({ hls: true, hdr: true, max_audio_channels: 6 })
    expect(caps.containers).toContain('mp4')
  })

  it('needs HEVC for HDR, clamps channels and falls back without HLS', () => {
    const noHevc = { canPlayType: (t: string) => (t.includes('hvc1') ? '' : 'maybe') }
    const caps = detectCapabilities(noHevc, { hdr: true, channels: 32, nativeHls: false, mse: false })
    expect(caps).toMatchObject({ hdr: false, hls: false, max_audio_channels: 8 })
  })
})

describe('languageName', () => {
  it('names ISO 639-2 codes', () => {
    expect(languageName('fre')).toBe('French')
    expect(languageName('eng')).toBe('English')
    expect(languageName('und')).toBeNull()
  })
  it('names them without Intl.DisplayNames (Hermes on tvOS)', () => {
    vi.stubGlobal('Intl', Object.assign(Object.create(Intl), { DisplayNames: undefined }))
    try {
      expect(languageName('fre')).toBe('French')
      expect(languageName('ger')).toBe('German')
      expect(languageName('xyz')).toBe('xyz')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

import { expiresIn, inviteLink } from '../src/invite'

describe('invites', () => {
  it('builds the join link on this server', () => {
    expect(inviteLink('http://den.local:8730/', 'inv_a-b_c')).toBe('http://den.local:8730/join/inv_a-b_c')
  })
  it('says when an invite stops working', () => {
    const now = Date.parse('2026-01-01T00:00:00Z')
    expect(expiresIn('2026-01-08T00:00:00Z', now)).toBe('Expires in 7 days')
    expect(expiresIn('2026-01-02T00:00:00Z', now)).toBe('Expires in 1 day')
    expect(expiresIn('2026-01-01T05:30:00Z', now)).toBe('Expires in 5 h')
    expect(expiresIn('2026-01-01T00:20:00Z', now)).toBe('Expires in less than an hour')
    expect(expiresIn('2025-12-31T00:00:00Z', now)).toBe('Expired')
  })
})

import { avatarColor, initial } from '../src/avatar'
import { initialSubtitle, sameLanguage } from '../src/playback'

describe('profiles', () => {
  it('gives each person a stable initials colour', () => {
    expect(avatarColor('a1b2')).toBe(avatarColor('a1b2'))
    expect(new Set(['a', 'b', 'c', 'd', 'e', 'f'].map(avatarColor)).size).toBeGreaterThan(2)
    expect(initial('  sam')).toBe('S')
  })
  it('picks the first subtitles from the preference', () => {
    const tracks = [
      { index: 3, language: 'eng', forced: true, image: false },
      { index: 4, language: 'fra', forced: false, image: false },
      { index: 5, language: 'fre', forced: false, image: true },
    ]
    expect(initialSubtitle(tracks, 'eng', { subtitle_mode: 'off' })).toBeNull()
    expect(initialSubtitle(tracks, 'eng', { subtitle_mode: 'forced' })).toBe(3)
    expect(initialSubtitle(tracks, 'eng', { subtitle_mode: 'always', subtitle_language: 'fre' })).toBe(4)
    expect(initialSubtitle(tracks, 'eng', { subtitle_mode: 'always', subtitle_language: 'jpn' })).toBe(3)
    expect(initialSubtitle(tracks, 'jpn', { subtitle_mode: 'forced' })).toBeNull()
    expect(sameLanguage('ger', 'deu')).toBe(true)
  })
})

import { formatRuntime, formatScore, mergeScores, rtCaption } from '../src/format'

describe('rich metadata formatting', () => {
  it('formats runtimes', () => {
    expect(formatRuntime(136)).toBe('2 h 16 min')
    expect(formatRuntime(120)).toBe('2 h')
    expect(formatRuntime(47)).toBe('47 min')
    expect(formatRuntime(null)).toBeNull()
  })
  it('formats scores per source', () => {
    expect(formatScore({ source: 'tmdb', value: 8.217, max: 10 })).toEqual({ source: 'TMDB', value: '8.2' })
    expect(formatScore({ source: 'imdb', value: 8, max: 10 })).toEqual({ source: 'IMDb', value: '8.0' })
    expect(formatScore({ source: 'rotten_tomatoes', value: 88, max: 100 })).toEqual({ source: 'Rotten Tomatoes', value: '88%' })
    expect(formatScore({ source: 'metacritic', value: 73, max: 100 })).toEqual({ source: 'Metacritic', value: '73' })
  })
  it('captions the Tomatometer and merges scores without duplicates', () => {
    const tmdb = { source: 'tmdb', value: 7.1, max: 10 }
    const rt = { source: 'rotten_tomatoes', value: 87.6, max: 100 }
    expect(rtCaption([tmdb, rt])).toBe('RT 88%')
    expect(rtCaption([tmdb])).toBeNull()
    expect(rtCaption(undefined)).toBeNull()
    expect(mergeScores([tmdb], [{ ...tmdb, value: 1 }, rt])).toEqual([tmdb, rt])
  })
})

import { formatEta, formatSpeed } from '../src/format'

describe('download formatting', () => {
  it('formats speeds and time left', () => {
    expect(formatSpeed(1_572_864)).toBe('1.5 MB/s')
    expect(formatSpeed(0)).toBe('')
    expect(formatEta(4000)).toBe('1 h 7 min left')
    expect(formatEta(20)).toBe('1 min left')
    expect(formatEta(null)).toBe('')
  })
})

import { episodeCode, providerImage } from '../src/wanted'

describe('wanted helpers', () => {
  it('shrinks TMDB images and leaves others alone', () => {
    expect(providerImage('https://image.tmdb.org/t/p/original/a.jpg')).toBe('https://image.tmdb.org/t/p/w342/a.jpg')
    expect(providerImage('https://static.tvmaze.com/a.jpg')).toBe('https://static.tvmaze.com/a.jpg')
    expect(providerImage(null)).toBeUndefined()
  })
  it('formats episode codes', () => {
    expect(episodeCode(1, 2)).toBe('S01E02')
    expect(episodeCode(3)).toBe('Season 3')
  })
})

import { addDays, weekStart } from '../src/wanted'

describe('calendar days', () => {
  it('moves across months and finds Mondays', () => {
    expect(addDays('2026-11-30', 6)).toBe('2026-12-06')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(weekStart('2026-12-03')).toBe('2026-11-30')
    expect(weekStart('2026-11-30')).toBe('2026-11-30')
    expect(weekStart('2026-12-06')).toBe('2026-11-30')
  })
})

import { wantedLine } from '../src/wanted'

describe('wanted lines', () => {
  const dl = (stage: string, progress = 0.42) => ({ status: 'downloading', monitored: true, download: { stage, progress, library_name: 'Movies' } })
  it('says where the download is, and that a finished one is still to be added', () => {
    expect(wantedLine(dl('downloading'))).toBe('Downloading 42%')
    expect(wantedLine(dl('queued'))).toBe('Waiting its turn')
    expect(wantedLine(dl('paused'))).toBe('Paused at 42%')
    expect(wantedLine(dl('stalled'))).toBe('Stalled at 42%, no peers')
    expect(wantedLine(dl('importing', 1))).toBe('Downloaded, adding to Movies')
    expect(wantedLine(dl('import_failed', 1))).toBe('Couldn’t add to Movies')
  })
  it('says what Lithium does without a download', () => {
    expect(wantedLine({ status: 'missing', monitored: true }, 'Movies')).toBe('Looking for a release')
    expect(wantedLine({ status: 'missing', monitored: false })).toBe('Not wanted for now')
    expect(wantedLine({ status: 'available', monitored: true }, 'Movies')).toBe('In Movies')
    expect(wantedLine({ status: 'upgradable', monitored: true }, 'Movies')).toBe('In Movies, looking for better')
    // An older server: no download detail.
    expect(wantedLine({ status: 'downloading', monitored: true })).toBe('Downloading')
  })
})
