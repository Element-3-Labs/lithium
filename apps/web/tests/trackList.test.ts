import { describe, expect, it } from 'vitest'
import { audioQuality } from '@/components/title/TrackList'

describe('audioQuality', () => {
  it('names the format and rounds the bitrate to kbps', () => {
    expect(audioQuality('flac', 1_411_200)).toBe('FLAC · 1,411 kbps')
    expect(audioQuality('mp3', 320_000)).toBe('MP3 · 320 kbps')
    expect(audioQuality('pcm_s16le', 1_411_200)).toBe('WAV · 1,411 kbps')
    expect(audioQuality('dsd_lsbf', null)).toBe('DSD_LSBF')
  })
  it('leaves out what is unknown', () => {
    expect(audioQuality(null, 256_000)).toBe('256 kbps')
    expect(audioQuality('aac', 0)).toBe('AAC')
    expect(audioQuality(undefined, undefined)).toBe('')
  })
})
