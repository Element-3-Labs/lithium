import { describe, expect, it } from 'vitest'
import { type Row, rankBoard } from '../functions/lib/board'
import { checkDonation } from '../functions/lib/donation'
import { signStripePayload, verifyStripeSignature } from '../functions/lib/stripe'

const valid = { amount_cents: 2500, currency: 'EUR', name: 'Mia', message: 'Thanks!', public: true }

describe('checkDonation', () => {
  it('accepts a valid donation and normalizes the currency', () => {
    expect(checkDonation(valid)).toEqual({ ok: true, donation: { amountCents: 2500, currency: 'eur', name: 'Mia', message: 'Thanks!', public: true } })
  })

  it.each([
    [{ amount_cents: 50 }, 'minimum'],
    [{ amount_cents: 1_000_001 }, 'maximum'],
    [{ amount_cents: 25.5 }, 'amount'],
    [{ amount_cents: '2500' }, 'amount'],
    [{ currency: 'XYZ' }, 'CHF, EUR or USD'],
    [{ public: 'yes' }, 'not valid'],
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

describe('verifyStripeSignature', () => {
  const secret = 'whsec_test'
  const body = '{"type":"checkout.session.completed"}'
  const now = 1_800_000_000

  it('accepts a fresh, correct signature', async () => {
    expect(await verifyStripeSignature(body, await signStripePayload(body, secret, now), secret, now + 10)).toBe(true)
  })

  it('accepts when one of several v1 signatures matches (secret rotation)', async () => {
    const header = (await signStripePayload(body, secret, now)).replace('v1=', 'v1=deadbeef,v1=')
    expect(await verifyStripeSignature(body, header, secret, now)).toBe(true)
  })

  it('rejects a tampered body', async () => {
    expect(await verifyStripeSignature(body.replace('completed', 'expired'), await signStripePayload(body, secret, now), secret, now)).toBe(false)
  })

  it('rejects another secret', async () => {
    expect(await verifyStripeSignature(body, await signStripePayload(body, 'whsec_other', now), secret, now)).toBe(false)
  })

  it('rejects a stale or future timestamp', async () => {
    const header = await signStripePayload(body, secret, now)
    expect(await verifyStripeSignature(body, header, secret, now + 301)).toBe(false)
    expect(await verifyStripeSignature(body, header, secret, now - 301)).toBe(false)
  })

  it('rejects a missing or malformed header', async () => {
    expect(await verifyStripeSignature(body, null, secret, now)).toBe(false)
    expect(await verifyStripeSignature(body, 'nonsense', secret, now)).toBe(false)
    expect(await verifyStripeSignature(body, `t=${now}`, secret, now)).toBe(false)
  })
})

describe('rankBoard', () => {
  const row = (r: Partial<Row>): Row => ({ name: 'Mia', message: '', amount_cents: 1000, currency: 'chf', public: 1, hidden: 0, created_at: '2026-12-01T00:00:00Z', ...r })

  it('groups by name, case-insensitively, and ranks by total', () => {
    const board = rankBoard([
      row({ name: 'Mia', amount_cents: 1000, created_at: '2026-12-01' }),
      row({ name: 'Leo', amount_cents: 3500 }),
      row({ name: 'mia ', amount_cents: 3000, created_at: '2026-12-02', message: 'Keep going' }),
    ])
    expect(board.donors.map((d) => [d.name, d.totalChfCents, d.donations])).toEqual([['mia ', 4000, 2], ['Leo', 3500, 1]])
    expect(board.donors[0]!.message).toBe('Keep going')
  })

  it('converts currencies to CHF', () => {
    expect(rankBoard([row({ currency: 'eur', amount_cents: 1000 })]).donors[0]!.totalChfCents).toBe(940)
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
