import { describe, expect, it } from 'vitest'
import { audioDetails, audioFormat } from '@/components/title/TrackList'

describe('audioFormat', () => {
  it('names the format from the probed codec', () => {
    expect(audioFormat('flac')).toBe('FLAC')
    expect(audioFormat('mp3')).toBe('MP3')
    expect(audioFormat('pcm_s16le')).toBe('WAV')
    expect(audioFormat('dsd_lsbf')).toBe('DSD_LSBF')
    expect(audioFormat(null)).toBe('')
  })
})

describe('audioDetails', () => {
  it('lists bitrate, sample rate and channels, leaving out what is unknown', () => {
    expect(audioDetails(1_411_200, 44_100, 2)).toBe('1,411 kbps · 44.1 kHz · Stereo')
    expect(audioDetails(320_000, 48_000, 1)).toBe('320 kbps · 48 kHz · Mono')
    expect(audioDetails(null, 96_000, 6)).toBe('96 kHz · 5.1')
    expect(audioDetails(0, null, 3)).toBe('3 channels')
    expect(audioDetails(undefined, undefined, undefined)).toBe('')
  })
})
