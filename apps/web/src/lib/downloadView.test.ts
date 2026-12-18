import { describe, expect, it } from 'vitest'
import { DEFAULT_VIEW, parseDownloadView } from './downloadView'

const offered = { filters: ['all', 'seeding'], sorts: ['added', 'name'] }

describe('parseDownloadView', () => {
  it('reads a saved view', () => {
    const view = { filter: 'seeding', sort: 'name', indexer: 'Example', library: '__none', query: 'heat' }
    expect(parseDownloadView(JSON.stringify(view), offered)).toEqual(view)
  })
  it('keeps the defaults for nothing saved, bad JSON or a value that is not an object', () => {
    expect(parseDownloadView(null, offered)).toEqual(DEFAULT_VIEW)
    expect(parseDownloadView('{oops', offered)).toEqual(DEFAULT_VIEW)
    expect(parseDownloadView('null', offered)).toEqual(DEFAULT_VIEW)
    expect(parseDownloadView('3', offered)).toEqual(DEFAULT_VIEW)
  })
  it('drops a chip or sort no longer offered, and values of the wrong type', () => {
    expect(parseDownloadView(JSON.stringify({ filter: 'gone', sort: 'size', indexer: 4, query: ['x'] }), offered)).toEqual(DEFAULT_VIEW)
    expect(parseDownloadView(JSON.stringify({ sort: 'name' }), offered)).toEqual({ ...DEFAULT_VIEW, sort: 'name' })
  })
})
