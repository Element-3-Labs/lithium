import { describe, expect, it } from 'vitest'
import { trackerStatus } from '../src/tracking'

const link = (over: object) => ({ kind: 'trakt', name: 'ana', enabled: true, synced_at: null, last_error: null, sync_added: null, sync_sent: null, ...over })

describe('trackerStatus', () => {
  it('says what the last sync did', () => {
    expect(trackerStatus(link({}))).toBe('Syncing for the first time…')
    expect(trackerStatus(link({ last_error: 'Trakt answered 500' }))).toBe('Not synced yet')
    const at = new Date(Date.now() - 5 * 60_000).toISOString()
    expect(trackerStatus(link({ synced_at: at, sync_added: 3, sync_sent: 2 }))).toMatch(/^Synced .+: 3 added here, 2 sent$/)
    expect(trackerStatus(link({ synced_at: at, sync_added: 0, sync_sent: 0 }))).toMatch(/^Synced [^:]+$/)
    expect(trackerStatus(link({ kind: 'letterboxd', synced_at: at, sync_added: 1, sync_sent: 4 }))).toMatch(/: 1 added here$/)
  })
})
