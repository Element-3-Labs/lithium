import { describe, expect, it } from 'vitest'
import { hiddenIds, type Row, rankBoard, sessionsToRows, type StripeSession } from '../functions/lib/board'
import { checkDonation } from '../functions/lib/donation'

const valid = { amount_cents: 2500, currency: 'USD', name: 'Mia', message: 'Thanks!', public: true }

describe('checkDonation', () => {
  it('accepts a valid donation and normalizes the currency', () => {
    expect(checkDonation(valid)).toEqual({ ok: true, donation: { amountCents: 2500, currency: 'usd', name: 'Mia', message: 'Thanks!', public: true, hideAmount: false } })
  })

  it('keeps the amount private only for donors on the board', () => {
    expect(checkDonation({ ...valid, hide_amount: true })).toMatchObject({ ok: true, donation: { hideAmount: true } })
    expect(checkDonation({ ...valid, public: false, hide_amount: true })).toMatchObject({ ok: true, donation: { hideAmount: false } })
  })

  it.each([
    [{ amount_cents: 50 }, 'minimum'],
    [{ amount_cents: 1_000_001 }, 'maximum'],
    [{ amount_cents: 25.5 }, 'amount'],
    [{ amount_cents: '2500' }, 'amount'],
    [{ currency: 'XYZ' }, 'in USD'],
    [{ currency: 'EUR' }, 'in USD'],
    [{ public: 'yes' }, 'not valid'],
    [{ hide_amount: 'yes' }, 'not valid'],
    [{ name: 'x'.repeat(41) }, 'name'],
    [{ message: 'x'.repeat(141) }, 'message'],
    [{ name: '  ' }, 'Add a name'],
  ])('rejects %o', (patch, error) => {
    const result = checkDonation({ ...valid, ...patch })
    expect(result.ok).toBe(false)
    expect(!result.ok && result.error).toContain(error)
  })

  it('accepts the bounds', () => {
    expect(checkDonation({ ...valid, amount_cents: 100 }).ok).toBe(true)
    expect(checkDonation({ ...valid, amount_cents: 1_000_000 }).ok).toBe(true)
  })

  it('strips control and invisible characters', () => {
    const r = checkDonation({ ...valid, name: 'Mi\u0000a‮', message: 'hi\n\tthere​' })
    expect(r.ok && r.donation).toMatchObject({ name: 'Mia', message: 'hi there' })
  })

  it('allows an anonymous donation without a name', () => {
    expect(checkDonation({ ...valid, name: '', public: false }).ok).toBe(true)
  })

  it('rejects non-objects', () => {
    expect(checkDonation(null).ok).toBe(false)
    expect(checkDonation('x').ok).toBe(false)
  })
})

describe('rankBoard', () => {
  const row = (r: Partial<Row>): Row => ({ name: 'Mia', message: '', amount_cents: 1000, currency: 'usd', public: 1, hide_amount: 0, hidden: 0, created_at: '2026-12-01T00:00:00Z', ...r })

  it('groups by name, case-insensitively, and ranks by total', () => {
    const board = rankBoard([
      row({ name: 'Mia', amount_cents: 1000, created_at: '2026-12-01' }),
      row({ name: 'Leo', amount_cents: 3500 }),
      row({ name: 'mia ', amount_cents: 3000, created_at: '2026-12-02', message: 'Keep going' }),
    ])
    expect(board.donors.map((d) => [d.name, d.totalUsdCents, d.donations])).toEqual([['mia ', 4000, 2], ['Leo', 3500, 1]])
    expect(board.donors[0]!.message).toBe('Keep going')
  })

  it('ranks a private donor by their total without showing it, even if only one donation was private', () => {
    const board = rankBoard([
      row({ name: 'Leo', amount_cents: 3000 }),
      row({ name: 'Mia', amount_cents: 2500 }),
      row({ name: 'Mia', amount_cents: 2500, hide_amount: 1 }),
    ])
    expect(board.donors.map((d) => [d.name, d.totalUsdCents])).toEqual([['Mia', null], ['Leo', 3000]])
  })

  it('converts earlier CHF and EUR donations to USD', () => {
    expect(rankBoard([row({ currency: 'eur', amount_cents: 1000 })]).donors[0]!.totalUsdCents).toBe(1170)
  })

  it('counts anonymous donations without listing them', () => {
    const board = rankBoard([row({ public: 0, name: 'Secret' }), row({ public: 0, name: '' }), row({})])
    expect(board.anonymous).toBe(2)
    expect(board.donors.map((d) => d.name)).toEqual(['Mia'])
  })

  it('ignores hidden donations entirely', () => {
    const board = rankBoard([row({ hidden: 1, amount_cents: 99_999 }), row({ name: 'Leo' }), row({ hidden: 1, public: 0 })])
    expect(board.donors.map((d) => d.name)).toEqual(['Leo'])
    expect(board.anonymous).toBe(0)
  })

  it('breaks ties by who gave first, and keeps the top 50', () => {
    const rows = Array.from({ length: 60 }, (_, i) => row({ name: `D${i}`, created_at: `2026-12-${String(60 - i).padStart(2, '0')}` }))
    const board = rankBoard(rows)
    expect(board.donors).toHaveLength(50)
    expect(board.donors[0]!.name).toBe('D59')
  })
})

describe('sessionsToRows', () => {
  const session = (s: Partial<StripeSession>): StripeSession => ({
    id: 'cs_1', amount_total: 2500, currency: 'EUR', payment_status: 'paid', created: 1_800_000_000,
    metadata: { source: 'lithium-website', name: 'Mia', message: 'Merci', public: 'true' }, ...s,
  })

  it('turns paid donations from this site into rows', () => {
    expect(sessionsToRows([session({})], new Set())).toEqual([
      { name: 'Mia', message: 'Merci', amount_cents: 2500, currency: 'eur', public: 1, hide_amount: 0, hidden: 0, created_at: '2027-01-15T08:00:00.000Z' },
    ])
  })

  it('ignores unpaid sessions and other payments on the account', () => {
    const rows = sessionsToRows([
      session({ id: 'a', payment_status: 'unpaid' }),
      session({ id: 'b', metadata: { name: 'Shop order' } }),
      session({ id: 'c', amount_total: null }),
    ], new Set())
    expect(rows).toEqual([])
  })

  it('cleans metadata again and keeps nameless donations anonymous', () => {
    const [row] = sessionsToRows([session({ metadata: { source: 'lithium-website', name: '  \u202e ', message: 'x'.repeat(200), public: 'true' } })], new Set())
    expect(row).toMatchObject({ name: '', public: 0 })
    expect(row!.message).toHaveLength(140)
  })

  it('reads a private amount from the metadata', () => {
    expect(sessionsToRows([session({ metadata: { source: 'lithium-website', name: 'Mia', message: '', public: 'true', hide_amount: 'true' } })], new Set())[0]!.hide_amount).toBe(1)
  })

  it('marks hidden sessions', () => {
    expect(sessionsToRows([session({ id: 'cs_bad' })], hiddenIds('cs_x, cs_bad\ncs_y'))[0]!.hidden).toBe(1)
  })
})
