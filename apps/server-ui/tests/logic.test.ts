import { describe, expect, it } from 'vitest'
import { pickNeighbor, type Box } from '~/composables/spatialNav'
import { nextStep, setupSteps } from '~/composables/useSetupChecklist'
import { formatBytes, formatDuration, plural, timeAgo } from '~/utils/format'

// useApi imports Nuxt auto-imports at module level only inside functions, so the pure helper is importable.
import { problemMessage } from '~/composables/useApi'

describe('problemMessage', () => {
  it('prefers detail, then title', () => {
    expect(problemMessage(400, { title: 'Bad Request', detail: 'password must be 8 to 1024 characters' })).toBe(
      'password must be 8 to 1024 characters',
    )
    expect(problemMessage(404, { title: 'Not Found', status: 404 })).toBe('Not Found')
  })
  it('handles plain text and unreachable servers', () => {
    expect(problemMessage(422, 'Failed to deserialize')).toBe('Failed to deserialize')
    expect(problemMessage(0, null)).toBe('The server could not be reached.')
    expect(problemMessage(500, undefined)).toBe('Something went wrong (500).')
  })
})

describe('setup checklist', () => {
  it('names the first missing step', () => {
    expect(nextStep(setupSteps({ libraries: 0, tmdbKeySet: false, accounts: 1 }))?.id).toBe('library')
    expect(nextStep(setupSteps({ libraries: 2, tmdbKeySet: false, accounts: 1 }))?.id).toBe('tmdb')
    expect(nextStep(setupSteps({ libraries: 2, tmdbKeySet: true, accounts: 1 }))?.id).toBe('household')
    expect(nextStep(setupSteps({ libraries: 2, tmdbKeySet: true, accounts: 3 }))).toBeUndefined()
  })
})

describe('spatial navigation', () => {
  const box = (left: number, top: number): Box => ({ left, top, width: 100, height: 100 })
  // A 3x2 grid of tiles plus a sidebar item at the far left.
  const grid = [box(200, 0), box(320, 0), box(440, 0), box(200, 120), box(320, 120), box(440, 120)]
  const sidebar = box(0, 0)

  it('moves within a grid', () => {
    expect(pickNeighbor(grid[0]!, grid, 'right')).toBe(1)
    expect(pickNeighbor(grid[1]!, grid, 'down')).toBe(4)
    expect(pickNeighbor(grid[4]!, grid, 'up')).toBe(1)
    expect(pickNeighbor(grid[5]!, grid, 'left')).toBe(4)
  })
  it('prefers the aligned neighbor over a closer diagonal one', () => {
    const candidates = [box(320, 120), box(200, 260)]
    expect(pickNeighbor(box(200, 120), candidates, 'down')).toBe(1)
  })
  it('reaches the sidebar from the first column and stops at edges', () => {
    expect(pickNeighbor(grid[0]!, [sidebar, ...grid], 'left')).toBe(0)
    expect(pickNeighbor(grid[2]!, grid, 'right')).toBe(-1)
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
  })
})

import { checkPlayback } from '~/utils/playback'

describe('checkPlayback', () => {
  // A Chrome-like browser: H.264/HEVC/AAC/Opus yes, Dolby no.
  const chrome = (type: string) => (/ac-3|ec-3/.test(type) ? '' : 'probably')

  it('flags Dolby audio the browser cannot decode', () => {
    const info = { container: 'mkv', video: [{ codec: 'hevc' }], audio: [{ codec: 'ac3', channels: 6 }, { codec: 'ac3', channels: 6 }] }
    expect(checkPlayback(info, chrome)).toEqual({ ok: false, part: 'audio', reason: 'its sound (Dolby Digital 5.1) isn’t supported by this browser' })
  })
  it('passes when any audio track is playable, and flags unknown video', () => {
    expect(checkPlayback({ container: 'mp4', video: [{ codec: 'h264' }], audio: [{ codec: 'ac3' }, { codec: 'aac' }] }, chrome)).toEqual({ ok: true })
    expect(checkPlayback({ container: 'avi', video: [{ codec: 'mpeg4' }], audio: [] }, chrome).ok).toBe(false)
  })
})
