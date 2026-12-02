import { describe, expect, it } from 'vitest'
import { shareStatusText } from '@/lib/shares'

describe('shareStatusText', () => {
  const now = new Date('2026-12-02T10:00:00').getTime()
  const at = (minutesAgo: number) => Math.round((now - minutesAgo * 60_000) / 1000)

  it('says how each state reads, with its tone', () => {
    expect(shareStatusText({ state: 'online', checked_at: at(2) }, now)).toEqual({ tone: 'success', text: 'Connected · checked 2 min ago' })
    expect(shareStatusText({ state: 'online', checked_at: at(0) }, now).text).toBe('Connected · checked just now')
    expect(shareStatusText({ state: 'online', checked_at: at(180) }, now).text).toBe('Connected · checked 3 h ago')
    expect(shareStatusText({ state: 'checking' }, now)).toEqual({ tone: 'muted', text: 'Checking…' })
    expect(shareStatusText({ state: 'unknown' }, now)).toEqual({ tone: 'muted', text: 'Not checked yet' })
  })

  it('says why an offline share can’t be reached, and since when', () => {
    const offline = shareStatusText({ state: 'offline', error: 'it didn’t answer in time', checked_at: at(30) }, now)
    expect(offline.tone).toBe('danger')
    expect(offline.text).toMatch(/^Can’t connect: it didn’t answer in time · since \d{1,2}:\d{2}/)
    expect(shareStatusText({ state: 'offline' }, now).text).toBe('Can’t connect: unknown reason')
  })
})
