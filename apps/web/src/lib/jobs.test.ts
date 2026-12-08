import { describe, expect, it } from 'vitest'
import { playingDetail } from './jobs'

const heat = { user: 'Alex', user_id: 1, title: 'Heat', item_id: 7, how: 'converting' as const, idle_seconds: 2 }

describe('playingDetail', () => {
  it('says who, where, how and when last heard', () => {
    expect(playingDetail({ ...heat, device: 'Living room TV' })).toBe('Alex · Living room TV · Converting · just now')
    expect(playingDetail({ ...heat, how: 'read', idle_seconds: 42 })).toBe('Alex · Reading the file · 42 s ago')
    expect(playingDetail({ ...heat, how: 'direct', device: null, idle_seconds: 125 })).toBe('Alex · Direct play · 2 min ago')
  })
})
