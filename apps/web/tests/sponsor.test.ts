import { describe, expect, it } from 'vitest'
import { sponsorUrl } from '../src/lib/sponsor'

describe('sponsorUrl', () => {
  it('builds the GitHub Sponsors checkout for a whole amount', () => {
    expect(sponsorUrl('25', 'one-time')).toEqual({ url: 'https://github.com/sponsors/Element-3-Labs/sponsorships?frequency=one-time&amount=25' })
    expect(sponsorUrl(' 007 ', 'recurring')).toEqual({ url: 'https://github.com/sponsors/Element-3-Labs/sponsorships?frequency=recurring&amount=7' })
  })

  it('refuses what GitHub would not take', () => {
    expect(sponsorUrl('0', 'one-time')).toEqual({ error: 'The minimum donation is 1 dollar.' })
    for (const bad of ['', '2.5', '-3', 'ten', '1e3']) expect(sponsorUrl(bad, 'one-time')).toEqual({ error: 'Enter a whole amount in dollars, like 15.' })
  })
})
