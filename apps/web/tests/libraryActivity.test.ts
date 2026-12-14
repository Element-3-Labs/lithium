import { describe, expect, it } from 'vitest'
import { activity, activityDetails, type Library } from '@/lib/libraries'

const library = (scanning: boolean, stats: Partial<Library['stats']>) =>
  ({ scanning, stats: { metadata_refreshing: 0, metadata_fetching: 0, metadata_waiting_key: 0, artwork_moving: 0, images_generating: 0, genres_reading: 0, ...stats } }) as Library

describe('activity', () => {
  it('is null when idle, failed matches included', () => {
    expect(activity(library(false, { metadata_pending: 4 }))).toBeNull()
  })
  it('names each busy state, scanning first', () => {
    expect(activity(library(true, { metadata_fetching: 2 }))).toBe('Scanning files')
    expect(activity(library(false, { metadata_fetching: 2 }))).toBe('Fetching posters and info')
    expect(activity(library(false, { metadata_refreshing: 1 }))).toBe('Refreshing info')
    expect(activity(library(false, { artwork_moving: 1 }))).toBe('Moving artwork')
    expect(activity(library(false, { images_generating: 5 }))).toBe('Generating pictures')
    expect(activity(library(false, { genres_reading: 40 }))).toBe('Reading genres')
    expect(activity(library(false, { images_generating: 5, genres_reading: 40 }))).toBe('Generating pictures')
  })
})

describe('activityDetails', () => {
  it('lists everything going on, with what is left', () => {
    expect(activityDetails(library(false, {}))).toEqual([])
    expect(activityDetails(library(true, { metadata_fetching: 120, genres_reading: 1 }))).toEqual([
      'Scanning files',
      'Fetching posters and info: 120 titles left',
      'Reading genres: 1 track left',
    ])
  })
  it('says a movie waits for a TMDB key, not that it is being fetched', () => {
    expect(activity(library(false, { metadata_fetching: 1, metadata_waiting_key: 1 }))).toBe('Waiting for a TMDB key')
    expect(activityDetails(library(false, { metadata_fetching: 3, metadata_waiting_key: 1 }))).toEqual([
      'Fetching posters and info: 2 titles left',
      'Waiting for a TMDB key: 1 movie (Settings → Metadata)',
    ])
  })
})
