import { describe, expect, it } from 'vitest'
import { audioFormat } from '@/components/title/TrackList'

describe('audioFormat', () => {
  it('names the format from the probed codec', () => {
    expect(audioFormat('flac')).toBe('FLAC')
    expect(audioFormat('mp3')).toBe('MP3')
    expect(audioFormat('pcm_s16le')).toBe('WAV')
    expect(audioFormat('dsd_lsbf')).toBe('DSD_LSBF')
    expect(audioFormat(null)).toBe('')
  })
})
