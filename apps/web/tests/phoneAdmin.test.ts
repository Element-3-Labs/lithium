import { describe, expect, it } from 'vitest'
import { onPhone } from '@/components/ServerLayout'

describe('server pages on a phone', () => {
  it('shows the status, the requests and the downloads, nothing else', () => {
    expect(onPhone('')).toBe(true)
    expect(onPhone('?tab=status')).toBe(true)
    expect(onPhone('?tab=activity')).toBe(false)
    expect(onPhone('/requests')).toBe(true)
    expect(onPhone('/downloads')).toBe(true)
    expect(onPhone('/downloads/5')).toBe(true)
    expect(onPhone('/downloads-old')).toBe(false)
    for (const rest of ['/libraries', '/jobs', '/wanted', '/users', '/matches', '/settings/server', '/settings/indexers']) expect(onPhone(rest), rest).toBe(false)
  })
})
