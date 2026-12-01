import { describe, expect, it } from 'vitest'
import { qualityName, streamLine } from '../src/lib/stream'

describe('stream lines', () => {
  it('names qualities as people say them', () => {
    expect(qualityName('bluray-1080p')).toBe('1080p Blu-ray')
    expect(qualityName('webdl-2160p')).toBe('2160p WEB-DL')
    expect(qualityName('unknown')).toBe('unknown')
  })
  it('says what a title streams from', () => {
    expect(streamLine({ state: 'available', quality: 'webdl-1080p', seeders: 40, checked_at: null })).toBe('Streams · 1080p WEB-DL · 40 seeders')
    expect(streamLine({ state: 'available', quality: null, seeders: 1, checked_at: null })).toBe('Streams · 1 seeder')
    expect(streamLine({ state: 'pending', quality: null, seeders: null, checked_at: null })).toBe('Checking sources…')
    expect(streamLine({ state: 'unavailable', quality: null, seeders: null, checked_at: null })).toBe('No release right now')
  })
})
