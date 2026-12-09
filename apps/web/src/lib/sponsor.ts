import { shell } from './connection'
import { createStore } from './store'
import { isTv, tvBrowser } from './tv'

/** Lithium on GitHub Sponsors: the same checkout the website's Donate page uses. */
export const SPONSORS = 'https://github.com/sponsors/Element-3-Labs'
export const PRESETS = [5, 10, 25, 50]
export type Frequency = 'one-time' | 'recurring'

/** The open sponsor dialog (one, in the default layout) and what gets focus back when it closes. */
export const sponsorOpen = createStore<{ opener: Element | null } | null>(null)
export const openSponsor = (opener: Element | null = document.activeElement) => sponsorOpen.set({ opener })

/** Not on TVs: paying there means a phone or a computer anyway. */
export const canSponsor = () => !isTv() && !shell()?.tv && !tvBrowser(navigator.userAgent)

/** The checkout address for `amount` (whole dollars, from 1, as typed) `frequency`, or why it can't be. */
export function sponsorUrl(amount: string, frequency: Frequency): { url: string } | { error: string } {
  const raw = amount.trim()
  if (!/^\d+$/.test(raw)) return { error: 'Enter a whole amount in dollars, like 15.' }
  const value = Number(raw)
  if (value < 1) return { error: 'The minimum donation is 1 dollar.' }
  const url = new URL(`${SPONSORS}/sponsorships`)
  url.searchParams.set('frequency', frequency)
  url.searchParams.set('amount', String(value))
  return { url: url.href }
}
