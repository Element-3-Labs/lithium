import type { Schemas } from '@lithium/api-client'
import { describe, expect, it } from 'vitest'
import { addedSubtitle, foundDetails, searchLanguage, SUBTITLE_LANGUAGES } from './subtitles'

const track = (index: number, language: string, external: boolean): Schemas['SubtitleTrack'] => ({ index, language, external, default: false, forced: false, image: false })

describe('subtitle search', () => {
  it('starts in the subtitle language, else the audio’s, else English', () => {
    expect(searchLanguage({ subtitle_language: 'fre', audio_language: 'ger' })).toBe('fre')
    expect(searchLanguage({ subtitle_language: '', audio_language: 'ger' })).toBe('ger')
    expect(searchLanguage(null)).toBe('eng')
  })

  it('lists languages by name', () => {
    const labels = SUBTITLE_LANGUAGES.map((l) => l.label)
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)))
  })

  it('describes a result', () => {
    const found = { downloads: 1, exact: true, forced: true, hearing_impaired: true, language: 'eng', provider_file_id: '1', release: 'x' }
    expect(foundDetails(found)).toBe('1 download · for the hard of hearing · foreign parts only')
    expect(foundDetails({ ...found, exact: false, forced: false, hearing_impaired: false, downloads: 3 })).toBe('3 downloads')
  })

  it('picks the last external track in the added language', () => {
    const tracks = [track(2, 'fre', false), track(3, 'fra', true), track(4, 'eng', true), track(5, 'fre', true)]
    expect(addedSubtitle(tracks, 'fre')?.index).toBe(5)
    expect(addedSubtitle(tracks, 'spa')).toBeUndefined()
  })
})
