import { describe, expect, it } from 'vitest'
import { libraryChanged, parseEvent, requestsChanged, retryDelay } from './events'

describe('parseEvent', () => {
  it('reads a JSON event', () => expect(parseEvent('{"type":"request.changed","data":{"id":1}}')).toEqual({ type: 'request.changed', data: { id: 1 } }))
  it('gives an event without data an empty one', () => expect(parseEvent('{"type":"x"}')).toEqual({ type: 'x', data: {} }))
  it('drops what is not an event', () => {
    expect(parseEvent('not json')).toBeNull()
    expect(parseEvent('null')).toBeNull()
    expect(parseEvent('{"data":{}}')).toBeNull()
  })
})

describe('requestsChanged', () => {
  it('follows requests, wanted titles, downloads and scans', () => {
    for (const type of ['request.changed', 'wanted.changed', 'download.progress', 'library.scan']) expect(requestsChanged({ type, data: {} })).toBe(true)
    expect(requestsChanged({ type: 'metadata.updated', data: {} })).toBe(false)
  })
})

describe('libraryChanged', () => {
  it('reloads on new info or a finished scan of this library only', () => {
    expect(libraryChanged({ type: 'metadata.updated', data: { library_id: 3 } }, 3)).toBe(true)
    expect(libraryChanged({ type: 'library.scan', data: { library_id: 3, state: 'finished' } }, 3)).toBe(true)
    expect(libraryChanged({ type: 'library.scan', data: { library_id: 3, state: 'running' } }, 3)).toBe(false)
    expect(libraryChanged({ type: 'metadata.updated', data: { library_id: 4 } }, 3)).toBe(false)
  })
})

it('retries 1 s doubling, at most 30 s', () => {
  expect([0, 1, 2, 10].map(retryDelay)).toEqual([1000, 2000, 4000, 30_000])
})
