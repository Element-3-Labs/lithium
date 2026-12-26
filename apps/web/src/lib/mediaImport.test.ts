import { describe, expect, it } from 'vitest'
import { CHUNK, finishBody, type ImportForm, nextPiece, sameFiles } from './mediaImport'

const form = (change: Partial<ImportForm>): ImportForm => ({ mode: 'hand', chosen: null, title: '', artist: '', year: '', air_date: '', tagline: '', overview: '', genres: '', studios: '', poster: null, files: [], ...change })
const row = (change: object) => ({ season: '', episode: '', disc: '', track: '', title: '', ...change })

describe('nextPiece', () => {
  it('goes on from what was received, to the end', () => {
    expect(nextPiece(CHUNK * 2 + 5, 0)).toEqual([0, CHUNK])
    expect(nextPiece(CHUNK * 2 + 5, CHUNK * 2)).toEqual([CHUNK * 2, CHUNK * 2 + 5])
    expect(nextPiece(10, 4)).toEqual([4, 10])
    expect(nextPiece(10, 10)).toBeNull()
  })
})

describe('sameFiles', () => {
  it('compares names and sizes, in order', () => {
    const files = [{ name: 'A.mkv', size: 5 }]
    expect(sameFiles([{ name: 'a.mkv', size: 5 }], files)).toBe(true)
    expect(sameFiles([{ name: 'a.mkv', size: 6 }], files)).toBe(false)
    expect(sameFiles([], files)).toBe(false)
  })
})

describe('finishBody', () => {
  it('describes a movie by hand', () => {
    const body = finishBody('movies', [{ name: 'a.mkv' }], form({ title: 'Ours', year: '2019', genres: 'Nature, , Sea', files: [row({})] }))
    expect(body.details).toMatchObject({ title: 'Ours', year: 2019, genres: ['Nature', 'Sea'] })
    expect(body.files).toEqual([])
    expect(body.provider_id).toBeUndefined()
  })
  it('numbers a matched show’s videos, not its subtitles', () => {
    const chosen = { provider_id: '169', title: 'X' }
    const body = finishBody('shows', [{ name: 'a.mkv' }, { name: 'a.srt' }], form({ mode: 'match', chosen, files: [row({ season: '1', episode: '02' }), row({ season: '1', episode: '1' })] }))
    expect(body).toEqual({ provider_id: '169', artist: undefined, files: [{ file: 0, season: 1, episode: 2, title: undefined }] })
  })
  it('adds to an album the library has', () => {
    const body = finishBody('music', [{ name: 'a.mp3' }], form({ mode: 'match', chosen: { item_id: 7, title: 'X' }, files: [row({ track: '3', title: 'Dusk' })] }))
    expect(body).toEqual({ item_id: 7, files: [{ file: 0, disc: undefined, track: 3, title: 'Dusk' }] })
  })
})
