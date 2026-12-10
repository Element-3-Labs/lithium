/** Lithium on GitHub Sponsors: the same checkout the website's Donate page uses. */
export const SPONSORS = 'https://github.com/sponsors/Element-3-Labs'
export const SPONSOR_PRESETS = [5, 10, 25, 50]
export type SponsorFrequency = 'one-time' | 'recurring'

/** The checkout address for `amount` (whole dollars, from 1, as typed) `frequency`, or why it can't be. */
export function sponsorUrl(amount: string, frequency: SponsorFrequency): { url: string } | { error: string } {
  const raw = amount.trim()
  if (!/^\d+$/.test(raw)) return { error: 'Enter a whole amount in dollars, like 15.' }
  const value = Number(raw)
  if (value < 1) return { error: 'The minimum donation is 1 dollar.' }
  // Built by hand: React Native's URL can't set search parameters. Both parts are safe as they are.
  return { url: `${SPONSORS}/sponsorships?frequency=${frequency}&amount=${value}` }
}
