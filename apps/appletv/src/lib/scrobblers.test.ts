import type { Schemas } from '@lithium/api-client'
import { describe, expect, it } from 'vitest'
import { importLine, scrobblersStatus, sentLine } from './scrobblers'

const linked = (over: Partial<Schemas['Scrobbler']>): Schemas['Scrobbler'] => ({ kind: 'lastfm', name: 'ana', enabled: true, importing: false, ...over })

describe('scrobblers', () => {
  it('says which services are linked', () => {
    expect(scrobblersStatus(null)).toBe('Not linked')
    expect(scrobblersStatus({ lastfm_available: true, linked: [] })).toBe('Not linked')
    expect(scrobblersStatus({ lastfm_available: true, linked: [linked({ kind: 'listenbrainz' }), linked({})] })).toBe('ListenBrainz, Last.fm')
  })

  it('tells where an import stands', () => {
    expect(importLine(linked({ importing: true }))).toBe('Importing your past plays…')
    expect(importLine(linked({}))).toBeNull()
    const at = new Date().toISOString()
    expect(importLine(linked({ imported_at: at, import_added: 1 }))).toMatch(/: 1 play added\.$/)
    expect(importLine(linked({ imported_at: at, import_added: 1200, import_missing: 3 }))).toMatch(/: 1,200 plays added, 3 plays of tracks that aren’t in your libraries\.$/)
  })

  it('says whether anything was sent', () => {
    expect(sentLine(linked({}))).toBe(' · nothing sent yet')
    expect(sentLine(linked({ last_ok_at: new Date().toISOString() }))).toMatch(/^ · last play sent /)
  })
})
