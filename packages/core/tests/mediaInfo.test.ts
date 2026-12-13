import type { Schemas } from '@lithium/api-client'
import { describe, expect, it } from 'vitest'
import { audioLine, mediaInfoSections, subtitleLine, videoLine } from '../src/mediaInfo'

const item = {
  id: 1,
  kind: 'movie',
  title: 'Night Sky',
  year: 2021,
  runtime: 118,
  genres: ['Drama', 'Sci-Fi'],
  studios: [],
  content_rating: 'PG-13',
  added_at: '2026-11-02T10:00:00Z',
  metadata_status: 'matched',
  external_ids: { tmdb: '412756' },
} as unknown as Schemas['ItemDetail']

const info: Schemas['MediaInfo'] = {
  container: 'mkv',
  duration: 7083.5,
  bitrate: 18_400_000,
  video: [{ index: 0, codec: 'hevc', width: 3840, height: 2160, profile: 'Main 10', bit_depth: 10, frame_rate: 23.976023, hdr: 'HDR10' }],
  audio: [
    { index: 1, codec: 'eac3', channels: 6, language: 'eng', sample_rate: 48000, default: true },
    { index: 2, codec: 'aac', channels: 2, language: 'fra', title: 'Commentary', default: false },
  ],
  subtitles: [{ index: 3, codec: 'subrip', language: null, forced: true, default: false }],
}

describe('media info', () => {
  it('lists the item, then its file and every stream', () => {
    const [about, file] = mediaInfoSections(item, [{ file: { id: 9, file_name: 'Night Sky (2021).mkv', size: 16_000_000_000, reachable: true, hdr: false }, info }])
    expect(about!.rows).toEqual([
      ['Kind', 'Movie'],
      ['Year', '2021'],
      ['Length', '118 min'],
      ['Genres', 'Drama, Sci-Fi'],
      ['Rating', 'PG-13'],
      ['Added', '2026-11-02'],
      ['Metadata', 'matched'],
      ['TMDB', '412756'],
    ])
    expect(file!.title).toBe('File')
    expect(Object.fromEntries(file!.rows)).toMatchObject({ Container: 'MKV', Length: '1:58:03', Bitrate: '18.4 Mb/s', Video: 'HEVC · 3840×2160 · Main 10 · 10-bit · 23.976 fps · HDR10', 'Audio 2': 'French · AAC · Stereo · Commentary', Subtitles: 'Unknown language · SUBRIP · forced' })
  })

  it('numbers several files, and shows a file not read yet by name and size', () => {
    const sections = mediaInfoSections(item, [
      { file: { id: 1, file_name: 'a.mkv', size: 2048, reachable: true, hdr: false }, info: null },
      { file: { id: 2, file_name: 'b.mkv', size: 4096, reachable: true, hdr: false }, info: null },
    ])
    expect(sections.map((s) => s.title)).toEqual(['About', 'File 1', 'File 2'])
    expect(sections[1]!.rows).toEqual([
      ['Name', 'a.mkv'],
      ['Size', '2.0 KB'],
    ])
  })

  it('names a linked server’s copy, its quality, and whether it can be reached', () => {
    const [, file] = mediaInfoSections(item, [{ file: { id: -3, file_name: 'On Den', size: 8_000_000_000, server: 'Den', reachable: false, width: 3840, height: 2160, hdr: true }, info: null }])
    expect(Object.fromEntries(file!.rows)).toMatchObject({ Server: 'Den (not reachable now)', Quality: '4K · HDR' })
  })

  it('describes streams with what is known only', () => {
    expect(videoLine({ index: 0, codec: 'h264' })).toBe('H264')
    expect(audioLine({ index: 0, codec: 'flac', channels: 2, sample_rate: 44100, default: true })).toBe('FLAC · 44.1 kHz · Stereo · default')
    expect(subtitleLine({ index: 0, codec: 'ass', language: 'eng', forced: false, default: true })).toBe('English · ASS · default')
  })

  it('gives a song’s bitrate in kbps', () => {
    const [, file] = mediaInfoSections(item, [{ file: { id: 1, file_name: 'a.mp3', size: 1, reachable: true, hdr: false }, info: { container: 'mp3', bitrate: 320_000, video: [], audio: [], subtitles: [] } }])
    expect(Object.fromEntries(file!.rows).Bitrate).toBe('320 kbps')
  })
})
