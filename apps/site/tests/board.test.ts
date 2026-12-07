import { describe, expect, it } from 'vitest'
import { hiddenLogins, type LifetimeValue, rankBoard, type Sponsorship } from '../functions/lib/board'

const sponsor = (login: string, name: string | null = login.toUpperCase()) => ({ login, name, avatarUrl: `https://a/${login}`, url: `https://github.com/${login}` })
const value = (login: string, cents: number, name?: string | null): LifetimeValue => ({ amountInCents: cents, sponsor: sponsor(login, name) })
const ship = (login: string, createdAt = '2026-01-01', privacyLevel: Sponsorship['privacyLevel'] = 'PUBLIC'): Sponsorship => ({ privacyLevel, createdAt, sponsorEntity: { login } })

describe('rankBoard', () => {
  it('ranks public sponsors by lifetime total, earliest first on a tie, and never sends amounts', () => {
    const board = rankBoard(
      [value('ann', 500), value('bob', 5000), value('cat', 500)],
      [ship('ann', '2026-03-01'), ship('bob'), ship('cat', '2026-02-01')],
      new Set(),
    )
    expect(board.supporters.map((s) => s.login)).toEqual(['bob', 'cat', 'ann'])
    expect(board.private).toBe(0)
    expect(board.supporters[0]).toEqual({ name: 'BOB', login: 'bob', avatar: 'https://a/bob', url: 'https://github.com/bob' })
    expect(JSON.stringify(board)).not.toMatch(/5000|amount|total/i)
  })

  it('counts a sponsor with any private sponsorship, or none seen, as private', () => {
    const board = rankBoard(
      [value('ann', 900), value('bob', 800), value('dan', 700)],
      [ship('ann'), ship('ann', '2026-05-01', 'PRIVATE'), ship('bob')],
      new Set(),
    )
    expect(board.supporters.map((s) => s.login)).toEqual(['bob'])
    expect(board.private).toBe(2)
  })

  it('skips hidden logins, zero totals and missing sponsors', () => {
    const board = rankBoard([value('ann', 100), value('bob', 0), { amountInCents: 50, sponsor: null }, value('cat', 10)], [ship('ann'), ship('bob'), ship('cat')], hiddenLogins('ann,\nzed'))
    expect(board).toEqual({ supporters: [expect.objectContaining({ login: 'cat' })], private: 0 })
  })

  it('cleans names, caps them and falls back to the login', () => {
    const board = rankBoard([value('ann', 3, 'A‮na'), value('bob', 2, null), value('cat', 1, 'x'.repeat(60))], [ship('ann'), ship('bob'), ship('cat')], new Set())
    expect(board.supporters.map((s) => s.name)).toEqual(['Ana', 'bob', 'x'.repeat(40)])
  })
})
