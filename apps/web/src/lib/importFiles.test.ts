import { describe, expect, it } from 'vitest'
import { groupFiles, guessEpisode, guessTitle, guessTrack } from './importFiles'

const files = (...names: string[]) => names.map((name) => ({ name }))
const names = (groups: { name: string }[][]) => groups.map((g) => g.map((f) => f.name))

describe('groupFiles', () => {
  it('gives each movie its own subtitles, and leaves out what it can’t take', () => {
    const { groups, skipped } = groupFiles('movies', files('Heat.mkv', 'Heatwave.mkv', 'Heatwave.srt', 'Heat.en.srt', 'readme.txt', 'lost.srt'))
    expect(names(groups)).toEqual([['Heat.mkv', 'Heat.en.srt'], ['Heatwave.mkv', 'Heatwave.srt']])
    expect(skipped.map((f) => f.name)).toEqual(['readme.txt', 'lost.srt'])
  })
  it('takes a lone video’s subtitles whatever their name', () => {
    expect(names(groupFiles('other', files('a.mp4', 'english.srt')).groups)).toEqual([['a.mp4', 'english.srt']])
  })
  it('keeps a show or an album together, in order', () => {
    expect(names(groupFiles('shows', files('e10.mkv', 'e2.mkv')).groups)).toEqual([['e2.mkv', 'e10.mkv']])
    expect(names(groupFiles('music', files('2.mp3', 'cover.jpg', 'photo.jpg', '1.mp3')).groups)).toEqual([['1.mp3', '2.mp3', 'cover.jpg']])
  })
  it('makes nothing of files without media', () => {
    expect(groupFiles('movies', files('a.srt')).groups).toEqual([])
  })
})

describe('names', () => {
  it('reads titles and years', () => {
    expect(guessTitle('The.Lost.Valley.2019.1080p.WEB-DL.mkv')).toEqual({ title: 'The Lost Valley', year: '2019' })
    expect(guessTitle('Our Trip (2020).mp4')).toEqual({ title: 'Our Trip', year: '2020' })
    expect(guessTitle('1917.mkv')).toEqual({ title: '1917', year: '' })
    expect(guessTitle('2001 A Space Odyssey 1968.mkv')).toEqual({ title: '2001 A Space Odyssey', year: '1968' })
    expect(guessTitle('Planet.S01E02.mkv')).toEqual({ title: 'Planet', year: '' })
  })
  it('reads episodes, else counts them', () => {
    expect(guessEpisode('Planet.S01E02.Deep.Sea.1080p.mkv', 0)).toEqual({ season: '1', episode: '2', title: 'Deep Sea' })
    expect(guessEpisode('planet 2x03.mkv', 0)).toEqual({ season: '2', episode: '3', title: '' })
    expect(guessEpisode('part one.mkv', 4)).toEqual({ season: '1', episode: '5', title: '' })
  })
  it('reads tracks', () => {
    expect(guessTrack('03 - Dusk.flac', 0)).toEqual({ track: '3', title: 'Dusk' })
    expect(guessTrack('Dusk.flac', 1)).toEqual({ track: '2', title: 'Dusk' })
  })
})
