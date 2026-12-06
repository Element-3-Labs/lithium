import { describe, expect, it } from 'vitest'
import { hiddenSlugs, type Member, rankBoard } from '../functions/lib/board'

const member = (m: { slug?: string; name?: string | null; incognito?: boolean; cents?: number; currency?: string; message?: string | null; since?: string } = {}): Member => ({
  account: { slug: m.slug ?? 'mia', name: m.name === undefined ? 'Mia' : m.name, isIncognito: m.incognito ?? false },
  totalDonations: { valueInCents: m.cents ?? 1000, currency: m.currency ?? 'USD' },
  publicMessage: m.message ?? null,
  createdAt: m.since ?? '2026-12-01T00:00:00Z',
})
const none = new Set<string>()

describe('rankBoard', () => {
  it('ranks backers by total, with their public message', () => {
    const board = rankBoard([member({ slug: 'mia', cents: 1000, message: 'Keep going' }), member({ slug: 'leo', name: 'Leo', cents: 3500 })], none)
    expect(board).toEqual({ donors: [{ name: 'Leo', totalUsdCents: 3500, message: '' }, { name: 'Mia', totalUsdCents: 1000, message: 'Keep going' }], anonymous: 0 })
  })

  it('counts incognito and nameless backers without listing them', () => {
    const board = rankBoard([member({ incognito: true, name: 'Secret' }), member({ name: null }), member({ name: ' ‮ ' }), member({ slug: 'leo', name: 'Leo' })], none)
    expect(board.donors.map((d) => d.name)).toEqual(['Leo'])
    expect(board.anonymous).toBe(3)
  })

  it('cleans names and messages written on Open Collective', () => {
    const [d] = rankBoard([member({ name: 'Mi\u0000a‮', message: `hi\n\tthere​${'x'.repeat(200)}` })], none).donors
    expect(d!.name).toBe('Mia')
    expect(d!.message.startsWith('hi there')).toBe(true)
    expect([...d!.message]).toHaveLength(140)
  })

  it('leaves out hidden backers, empty totals and other currencies', () => {
    const board = rankBoard([member({ slug: 'bad' }), member({ slug: 'zero', cents: 0 }), member({ slug: 'eur', currency: 'EUR' }), member({ slug: 'leo', name: 'Leo' })], hiddenSlugs('x, bad\ny'))
    expect(board).toEqual({ donors: [{ name: 'Leo', totalUsdCents: 1000, message: '' }], anonymous: 0 })
  })

  it('breaks ties by who gave first, and keeps the top 50', () => {
    const members = Array.from({ length: 60 }, (_, i) => member({ slug: `d${i}`, name: `D${i}`, since: `2026-12-${String(60 - i).padStart(2, '0')}` }))
    const board = rankBoard(members, none)
    expect(board.donors).toHaveLength(50)
    expect(board.donors[0]!.name).toBe('D59')
  })
})
