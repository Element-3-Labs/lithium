import { clean, MESSAGE_MAX, NAME_MAX } from './donation'

// Donations are taken in USD; earlier ones in CHF or EUR still count, converted.
// shortcut: fixed rates, only used to rank donors; use a rate source if those ever matter.
export const TO_USD: Record<string, number> = { usd: 1, chf: 1.25, eur: 1.17 }

export type Row = { name: string; message: string; amount_cents: number; currency: string; public: number; hide_amount: number; hidden: number; created_at: string }
/** totalUsdCents is null when the donor asked to keep their amount private; they keep their rank. */
export type Donor = { name: string; totalUsdCents: number | null; message: string; donations: number }
export type Board = { donors: Donor[]; anonymous: number }

export const BOARD_SIZE = 50

/** Public donors grouped by display name (case-insensitive), highest total first. Hidden rows don't count. */
export function rankBoard(rows: Row[]): Board {
  const groups = new Map<string, Omit<Donor, 'totalUsdCents'> & { totalUsdCents: number; private: boolean; first: string; last: string }>()
  let anonymous = 0
  for (const row of rows) {
    if (row.hidden) continue
    if (!row.public) {
      anonymous++
      continue
    }
    const usd = Math.round(row.amount_cents * (TO_USD[row.currency] ?? 0))
    const key = row.name.trim().toLowerCase()
    const g = groups.get(key)
    if (!g) {
      groups.set(key, { name: row.name, totalUsdCents: usd, private: !!row.hide_amount, message: row.message, donations: 1, first: row.created_at, last: row.created_at })
      continue
    }
    g.totalUsdCents += usd
    g.donations++
    // One private donation keeps the whole total private: it would show in the difference otherwise.
    if (row.hide_amount) g.private = true
    if (row.created_at < g.first) g.first = row.created_at
    if (row.created_at >= g.last) {
      g.last = row.created_at
      g.name = row.name
      if (row.message) g.message = row.message
    }
  }
  const donors = [...groups.values()]
    // Equal totals: whoever gave first ranks higher.
    .sort((a, b) => b.totalUsdCents - a.totalUsdCents || a.first.localeCompare(b.first))
    .slice(0, BOARD_SIZE)
    .map(({ name, totalUsdCents, private: hide, message, donations }) => ({ name, totalUsdCents: hide ? null : totalUsdCents, message, donations }))
  return { donors, anonymous }
}

/** What the board needs from a Stripe Checkout session (GET /v1/checkout/sessions). */
export type StripeSession = {
  id: string
  amount_total: number | null
  currency: string | null
  payment_status: string
  created: number
  metadata: Record<string, string> | null
}

/** Paid donations from this site, as board rows. `hidden` holds session ids a maintainer took off the board. */
export function sessionsToRows(sessions: StripeSession[], hidden: ReadonlySet<string>): Row[] {
  return sessions
    .filter((s) => s.payment_status === 'paid' && s.amount_total && s.currency && s.metadata?.source === 'lithium-website')
    .map((s) => {
      // Metadata came from the visitor through the checkout endpoint; check it again before showing it.
      const name = [...clean(s.metadata?.name)].slice(0, NAME_MAX).join('')
      const message = [...clean(s.metadata?.message)].slice(0, MESSAGE_MAX).join('')
      return {
        name,
        message,
        amount_cents: s.amount_total!,
        currency: s.currency!.toLowerCase(),
        public: s.metadata?.public === 'true' && name !== '' ? 1 : 0,
        hide_amount: s.metadata?.hide_amount === 'true' ? 1 : 0,
        hidden: hidden.has(s.id) ? 1 : 0,
        created_at: new Date(s.created * 1000).toISOString(),
      }
    })
}

/** HIDDEN_DONATIONS: Stripe session ids separated by commas, spaces or new lines. */
export const hiddenIds = (value: string | undefined) => new Set((value ?? '').split(/[\s,]+/).filter(Boolean))
