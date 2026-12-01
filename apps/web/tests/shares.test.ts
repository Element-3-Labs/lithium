import { describe, expect, it } from 'vitest'
import { isShareFolder, shareTestMessage } from '../src/lib/shares'

describe('network shares', () => {
  it('describes test results', () => {
    expect(shareTestMessage({ ok: true, entries: 1, shares: [], reason: null })).toBe('Connected. 1 item at the top of the share.')
    expect(shareTestMessage({ ok: true, entries: 12, shares: [], reason: null })).toBe('Connected. 12 items at the top of the share.')
    expect(shareTestMessage({ ok: true, entries: null, shares: ['media', 'backup'], reason: null })).toContain('media, backup')
    expect(shareTestMessage({ ok: false, entries: null, shares: [], reason: 'the sign-in failed: check the username and password' })).toBe(
      'Can’t connect: the sign-in failed: check the username and password.',
    )
  })

  it('tells share folders from local ones', () => {
    expect(isShareFolder('smb://nas/media/Movies')).toBe(true)
    expect(isShareFolder('SMB://nas/media')).toBe(true)
    expect(isShareFolder('/Volumes/media')).toBe(false)
  })
})
