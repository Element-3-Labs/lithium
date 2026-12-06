import { clean } from './text'

export const COLLECTIVE = 'lithium-stream'
export const NAME_MAX = 40
export const MESSAGE_MAX = 140
export const BOARD_SIZE = 50

export type Donor = { name: string; totalUsdCents: number; message: string }
export type Board = { donors: Donor[]; anonymous: number }

/** What the board needs from an Open Collective backer (account.members in the GraphQL v2 API). */
export type Member = {
  account: { slug: string; name: string | null; isIncognito: boolean }
  totalDonations: { valueInCents: number; currency: string }
  publicMessage: string | null
  createdAt: string
}

/**
 * Backers with a public profile, highest total first; incognito backers are only counted.
 * `hidden` holds account slugs a maintainer took off the board.
 */
export function rankBoard(members: Member[], hidden: ReadonlySet<string>): Board {
  let anonymous = 0
  const donors: (Donor & { since: string })[] = []
  for (const m of members) {
    if (hidden.has(m.account.slug) || m.totalDonations.valueInCents <= 0) continue
    // shortcut: the host takes USD, so other currencies are skipped; convert them if the host ever changes.
    if (m.totalDonations.currency !== 'USD') continue
    // Names and messages are written by backers on Open Collective; check them before showing them.
    const name = [...clean(m.account.name)].slice(0, NAME_MAX).join('')
    if (m.account.isIncognito || !name) {
      anonymous++
      continue
    }
    const message = [...clean(m.publicMessage)].slice(0, MESSAGE_MAX).join('')
    donors.push({ name, totalUsdCents: m.totalDonations.valueInCents, message, since: m.createdAt })
  }
  donors
    // Equal totals: whoever gave first ranks higher.
    .sort((a, b) => b.totalUsdCents - a.totalUsdCents || a.since.localeCompare(b.since))
  return { donors: donors.slice(0, BOARD_SIZE).map(({ name, totalUsdCents, message }) => ({ name, totalUsdCents, message })), anonymous }
}

/** HIDDEN_BACKERS: Open Collective account slugs separated by commas, spaces or new lines. */
export const hiddenSlugs = (value: string | undefined) => new Set((value ?? '').split(/[\s,]+/).filter(Boolean))
